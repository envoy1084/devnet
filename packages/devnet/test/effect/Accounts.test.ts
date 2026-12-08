import { assert, describe, layer } from "@effect/vitest"
import * as Accounts from "devnet/effect/Accounts"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Snapshot from "devnet/effect/Snapshot"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { type Address, erc20Abi, parseEther } from "viem"

import { anvilServices } from "../anvil.test-utils.ts"
import { tokenAbi, tokenBytecode } from "../fixtures/contracts/token.ts"

class Local extends Devnet.make("accounts").add({ l1: Chain.ethereum(), l2: Chain.ethereum() }) {}

const chains = Effect.all([Devnet.chain(Local, "l1"), Devnet.chain(Local, "l2")])
const balance = (chain: Chain.Handle, address: Address) => chain.use((client) => client.getBalance({ address }))

describe("Accounts", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("derive gives each label and index its own key, funded where asked without a block", () =>
        Effect.gen(function*() {
          const [l1, l2] = yield* chains
          const head = yield* l1.use((client) => client.getBlockNumber())
          const alice = yield* Accounts.derive(Local, "alice")
          const again = yield* Accounts.derive(Local, "alice", { fund: false })
          const second = yield* Accounts.derive(Local, "alice", {
            index: 1,
            fund: { chains: ["l1"], ether: BigInt(5) }
          })
          const bob = yield* Accounts.derive(Local, "bob", { fund: false })

          assert.strictEqual(again.address, alice.address)
          assert.notStrictEqual(second.address, alice.address)
          assert.notStrictEqual(bob.address, alice.address)
          assert.notInclude(l1.accounts.map((account) => account.address), alice.address)
          assert.strictEqual(yield* balance(l2, alice.address), parseEther("100"))
          assert.strictEqual(yield* balance(l1, second.address), BigInt(5))
          assert.strictEqual(yield* balance(l2, second.address), BigInt(0))
          assert.strictEqual(yield* l1.use((client) => client.getBlockNumber()), head)
        }).pipe(Snapshot.isolated(Local)))

      it.effect("fund sets ether and token balances, and setAllowance an allowance", () =>
        Effect.gen(function*() {
          const [l1] = yield* chains
          const token = yield* l1.use(async (client) =>
            (await client.waitForTransactionReceipt({
              hash: await client.deployContract({ abi: tokenAbi, bytecode: tokenBytecode })
            })).contractAddress!
          )
          const { address } = yield* Accounts.derive(Local, "funded", { fund: false })
          yield* l1.fund({ address, ether: BigInt(7), tokens: { [token]: BigInt(1000) } })
          yield* l1.setAllowance({ token, owner: address, spender: l1.accounts[0]!.address, amount: BigInt(9) })
          const [tokens, allowance] = yield* l1.use((client) =>
            Promise.all([
              client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
              client.readContract({
                address: token,
                abi: erc20Abi,
                functionName: "allowance",
                args: [address, l1.accounts[0]!.address]
              })
            ])
          )

          assert.strictEqual(yield* balance(l1, address), BigInt(7))
          assert.strictEqual(tokens, BigInt(1000))
          assert.strictEqual(allowance, BigInt(9))
        }).pipe(Snapshot.isolated(Local)))

      it.effect("lendEther tops the balance up for the impersonation and restores it exactly", () =>
        Effect.gen(function*() {
          const [l1] = yield* chains
          const { address } = yield* Accounts.derive(Local, "borrower", { fund: false })
          yield* l1.setBalance({ address, value: BigInt(3) })
          const during = yield* Effect.scoped(
            Effect.andThen(l1.impersonate({ address, lendEther: parseEther("1") }), balance(l1, address))
          )

          assert.strictEqual(during, parseEther("1") + BigInt(3))
          assert.strictEqual(yield* balance(l1, address), BigInt(3))
        }).pipe(Snapshot.isolated(Local)))

      it.effect("an impersonation left behind stops at the next reset", () =>
        Effect.gen(function*() {
          const [l1] = yield* chains
          const { address } = yield* Accounts.derive(Local, "leaked")
          yield* l1.use((client) => client.devnet.impersonate({ address }))
          yield* Snapshot.reset(Local)
          // Funded again, so the send can fail only for want of a signer.
          yield* l1.setBalance({ address, value: parseEther("1") })
          const error = yield* Effect.flip(
            l1.use((client) => client.sendTransaction({ account: address, to: address, value: BigInt(0) }))
          )

          assert.notStrictEqual(error.reason._tag, "TransactionRejected")
          assert.strictEqual(l1.transport.impersonations.size, 0)
          yield* Snapshot.reset(Local)
        }))
    }
  )
})
