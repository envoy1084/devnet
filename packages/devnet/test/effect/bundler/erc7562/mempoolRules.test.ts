import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { type Hex, parseEther, toHex } from "viem"
import { entryPoint07Address, formatUserOperationRequest, type UserOperation } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "../../../anvil.test-utils.ts"
import { aaContracts } from "../bundler.test-utils.ts"
import type { Case } from "./cases.ts"
import { deployProbes, operationFor, type Probes, rejectionOf } from "./probes.ts"

class Local extends Devnet.make("erc7562-mempool").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const plain: Case = { action: "", entity: "account", staked: false, expect: "ok" }
const sponsored: Case = { action: "", entity: "paymaster", staked: false, expect: "ok" }

const withFull = Effect.fnUntraced(function*<A, E, R>(
  body: (bundler: DevBundler.Service, l1: Chain.Handle<"l1", any>, probes: Probes) => Effect.Effect<A, E, R>
) {
  const l1 = yield* Devnet.chain(Local, "l1")
  yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
  const probes = yield* deployProbes(l1)
  const bundler = yield* DevBundler.make({ rpc: l1, validation: "full", bundling: "manual", http: false })
  return yield* body(bundler, l1, probes)
}, Effect.scoped)

const send = (bundler: DevBundler.Service, op: UserOperation) =>
  Effect.exit(bundler.request({
    method: "eth_sendUserOperation",
    params: [formatUserOperationRequest(op), entryPoint07Address]
  }))

// Queues an op without validating it, as bundler-spec-tests does to set up a mempool.
const queueUnchecked = (bundler: DevBundler.Service, op: UserOperation) =>
  bundler.request({
    method: "debug_bundler_sendUserOperationSkipValidation",
    params: [formatUserOperationRequest(op), entryPoint07Address]
  })

const other: Hex = "0x00000000000000000000000000000000000000dd"

describe("ERC-7562 mempool rules", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("STO-040: a paymaster that is another op's sender, and a sender that is another op's paymaster", () =>
        withFull((bundler, l1, probes) =>
          Effect.gen(function*() {
            const base = yield* operationFor(l1, probes, plain, BigInt(1))
            yield* queueUnchecked(bundler, { ...base, sender: probes.paymasters.unstaked })
            const asPaymaster = rejectionOf(yield* send(bundler, yield* operationFor(l1, probes, sponsored, BigInt(2))))
            yield* bundler.request({ method: "debug_bundler_clearMempool" })
            const victim = yield* operationFor(l1, probes, plain, BigInt(3))
            yield* queueUnchecked(bundler, {
              ...(yield* operationFor(l1, probes, sponsored, BigInt(4))),
              sender: other,
              paymaster: victim.sender
            })
            const asSender = rejectionOf(yield* send(bundler, victim))

            assert.strictEqual(asPaymaster?.code, -32502)
            assert.strictEqual(
              asPaymaster?.reason,
              `A paymaster at ${probes.paymasters.unstaked.toLowerCase()} in this UserOperation is used as a sender entity in another UserOperation currently in mempool (STO-040)`
            )
            assert.strictEqual(asSender?.code, -32502)
            assert.strictEqual(
              asSender?.reason,
              `The sender address ${victim.sender.toLowerCase()} is used as a different entity in another UserOperation currently in mempool (STO-040)`
            )
          })
        ))

      it.effect("STO-041: associated storage in a contract that is another op's sender", () =>
        withFull((bundler, l1, probes) =>
          Effect.gen(function*() {
            const base = yield* operationFor(l1, probes, plain, BigInt(5))
            yield* queueUnchecked(bundler, { ...base, sender: probes.target })
            const reads = { action: "target_assoc_read", entity: "account", staked: false, expect: "ok" } as const
            const refused = rejectionOf(yield* send(bundler, yield* operationFor(l1, probes, reads, BigInt(6))))
            const unrelated = yield* send(bundler, yield* operationFor(l1, probes, plain, BigInt(7)))

            assert.strictEqual(refused?.code, -32502)
            assert.include(refused?.reason, `${probes.target.toLowerCase()}, the sender of another UserOperation`)
            assert.isTrue(Exit.isSuccess(unrelated))
          })
        ))

      it.effect("AUTH-040: one sender's queued ops delegate to one address", () =>
        withFull((bundler, l1, probes) =>
          Effect.gen(function*() {
            const owner = privateKeyToAccount(`0x${"a4".repeat(32)}`)
            const first = yield* operationFor(l1, probes, plain, BigInt(8))
            const second = yield* operationFor(l1, probes, plain, BigInt(9))
            yield* l1.use((client) =>
              client.request({
                method: "anvil_setBalance" as never,
                params: [owner.address, toHex(parseEther("10"))] as never
              })
            )
            const signed = yield* l1.use(() =>
              owner.signAuthorization({ chainId: l1.chainId, contractAddress: first.sender, nonce: 0 })
            )
            yield* queueUnchecked(bundler, {
              ...first,
              sender: owner.address,
              nonce: BigInt(1) << BigInt(64),
              authorization: { ...signed, address: second.sender }
            })
            const refused = rejectionOf(
              yield* send(bundler, { ...first, sender: owner.address, nonce: BigInt(0), authorization: signed })
            )

            assert.strictEqual(refused?.code, -32602)
            assert.include(refused?.reason, "(AUTH-040)")
          })
        ))

      it.effect("EREP-010: a paymaster's deposit must cover every op it may pay for in the mempool", () =>
        withFull((bundler, l1, probes) =>
          Effect.gen(function*() {
            // About 6 ether each at this fee: the paymaster's 10 ether cover one, not two.
            const fees = { maxFeePerGas: BigInt(1_400_000_000_000), maxPriorityFeePerGas: BigInt(1_000_000_000) }
            const first = yield* send(bundler, yield* operationFor(l1, probes, sponsored, BigInt(10), fees))
            const second = rejectionOf(
              yield* send(bundler, yield* operationFor(l1, probes, sponsored, BigInt(11), fees))
            )

            assert.isTrue(Exit.isSuccess(first))
            assert.strictEqual(second?.code, -32508)
            assert.include(second?.reason, "(EREP-010)")
          })
        ))
    }
  )
})
