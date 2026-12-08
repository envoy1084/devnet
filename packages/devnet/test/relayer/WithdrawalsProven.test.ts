import { assert, describe, layer } from "@effect/vitest"
import * as Devnet from "devnet/effect/Devnet"
import { opDeposits, opWithdrawals, relayer } from "devnet/modules/relayer"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { parseEther } from "viem"
import { waitForTransactionReceipt } from "viem/actions"
import { getWithdrawals } from "viem/op-stack"

import { anvilServices } from "../anvil.test-utils.ts"
import { chains, deposit, op } from "./relayer.test-utils.ts"

class WithProven extends Devnet.make("relayer-proven").add(chains).enable(
  relayer({
    routes: [opDeposits({ from: "l1", to: "op" }), opWithdrawals({ from: "op", to: "l1", tier: "proven" })]
  })
) {}

const recipient = "0x00000000000000000000000000000000000c0de9"

describe("proven withdrawals", () => {
  layer(Layer.provideMerge(Devnet.layer(WithProven), anvilServices), {
    timeout: "60 seconds",
    excludeTestServices: true
  })(
    (it) => {
      it.effect("proves and finalizes a withdrawal with viem's own actions against a devnet proposal", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithProven)
          const { l1, op: l2 } = devnet
          const account = l2.accounts[0]!
          // ETH in the lockbox for the withdrawal to take.
          yield* deposit(l1, op.l2[901].l1Contracts.portal, { to: account.address, value: parseEther("1") })
          yield* devnet.relayer.flush({ route: "l1->op" })

          const initiated = yield* l2.use((client) =>
            client.initiateWithdrawal({
              account,
              request: { gas: BigInt(21_000), to: recipient, value: parseEther("0.1") },
              chain: null
            })
          )
          const receipt = yield* l2.use((client) =>
            waitForTransactionReceipt(client, { hash: initiated, pollingInterval: 50 })
          )
          const status = (yield* Effect.succeed(l1)).use((client) =>
            client.getWithdrawalStatus({ receipt, targetChain: l2.chain as never })
          )
          assert.strictEqual(yield* status, "waiting-to-prove")

          const [proposal] = yield* devnet.relayer.flush({ route: "op->l1" })
          assert.isDefined(proposal?.receipt)
          assert.strictEqual(yield* status, "ready-to-prove")

          const [withdrawal] = getWithdrawals(receipt)
          const game = yield* l1.use((client) =>
            client.getGame({ l2BlockNumber: receipt.blockNumber, targetChain: l2.chain as never })
          )
          const proof = yield* l2.use((client) => client.buildProveWithdrawal({ withdrawal: withdrawal!, game }))
          const proved = yield* l1.use((client) =>
            client.proveWithdrawal({ ...proof, account: l1.accounts[0]!, targetChain: l2.chain as never, chain: null })
          )
          yield* l1.use((client) => waitForTransactionReceipt(client, { hash: proved, pollingInterval: 50 }))
          assert.strictEqual(yield* status, "waiting-to-finalize")

          // The portal's proof maturity delay (7 days) and the registry's finality delay.
          yield* devnet.clock.advance("8 days")
          assert.strictEqual(yield* status, "ready-to-finalize")

          const finalized = yield* l1.use((client) =>
            client.finalizeWithdrawal({
              account: l1.accounts[0]!,
              withdrawal: withdrawal!,
              targetChain: l2.chain as never,
              chain: null
            })
          )
          yield* l1.use((client) => waitForTransactionReceipt(client, { hash: finalized, pollingInterval: 50 }))
          assert.strictEqual(yield* status, "finalized")
          assert.strictEqual(yield* l1.use((client) => client.getBalance({ address: recipient })), parseEther("0.1"))
        }))

      it.effect("proposes on demand", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithProven)
          const head = yield* devnet.op.use((client) => client.getBlockNumber())
          const proposal = yield* devnet.relayer.propose({ route: "op->l1" })
          assert.strictEqual(proposal.l2BlockNumber, head)
          const again = yield* devnet.relayer.propose({ route: "op->l1", l2BlockNumber: head })
          assert.strictEqual(again.game, proposal.game)
          assert.strictEqual(again.gameIndex, proposal.gameIndex)
        }))
    }
  )
})
