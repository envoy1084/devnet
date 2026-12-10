import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import type { ChainToken } from "devnet/effect/internal/chainParticipant"
import * as Isolation from "devnet/effect/Isolation"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { parseGwei } from "viem"

import { anvilServices } from "../../anvil.test-utils.ts"

class Local extends Devnet.make("snapshots").add({ l1: Chain.ethereum() }) {}

const rpc = <A>(chain: Chain.Handle, method: string, params: ReadonlyArray<unknown> = []) =>
  chain.use((client) => client.request({ method: method as never, params: params as never }) as Promise<A>)

const setup = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const participants = yield* Effect.flatMap(Isolation.registry(Local), (registry) => registry.participants)
  const participant = participants.find((p) => p.identifier === "chain/l1")!
  return {
    l1,
    snapshot: participant.snapshot as Effect.Effect<ChainToken, never>,
    revert: (token: ChainToken) => participant.revert(token)
  }
})

const head = (chain: Chain.Handle) => chain.use((client) => client.getBlock())

describe("chain snapshots", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("one snapshot can be reverted to again and again", () =>
        Effect.gen(function*() {
          const { l1, revert, snapshot } = yield* setup
          const token = yield* snapshot
          const start = yield* head(l1)
          yield* l1.mine({ blocks: 2 })
          yield* revert(token)
          const first = yield* head(l1)
          yield* l1.mine({ blocks: 2 })
          yield* revert(token)
          const second = yield* head(l1)

          assert.strictEqual(first.hash, start.hash)
          assert.strictEqual(second.hash, start.hash)
        }))

      it.effect("a snapshot dropped by reverting to an earlier one fails without a request", () =>
        Effect.gen(function*() {
          const { l1, revert, snapshot } = yield* setup
          const earlier = yield* snapshot
          yield* l1.mine()
          const later = yield* snapshot
          yield* revert(earlier)
          const logged = l1.transport.rpcLog.entries().length
          const error = yield* Effect.flip(revert(later))

          assert.strictEqual(error.reason._tag, "SnapshotNotFound")
          assert.strictEqual(l1.transport.rpcLog.entries().length, logged)
        }))

      it.effect("a snapshot anvil no longer knows fails with SnapshotNotFound", () =>
        Effect.gen(function*() {
          const { l1, revert, snapshot } = yield* setup
          const token = yield* snapshot
          yield* rpc(l1, "evm_revert", [token.id])
          const error = yield* Effect.flip(revert(token))

          assert.strictEqual(error.reason._tag, "SnapshotNotFound")
        }))

      it.effect("revert restores the mining mode and the timestamp interval", () =>
        Effect.gen(function*() {
          const { l1, revert, snapshot } = yield* setup
          const token = yield* snapshot
          yield* rpc(l1, "evm_setAutomine", [false])
          yield* rpc(l1, "anvil_setMiningPaused", [true])
          yield* rpc(l1, "anvil_setBlockTimestampInterval", [99])
          yield* revert(token)
          const mining = yield* Effect.all([
            rpc<boolean>(l1, "anvil_getAutomine"),
            rpc<boolean>(l1, "anvil_getMiningPaused"),
            rpc<number | null>(l1, "anvil_getIntervalMining")
          ])
          const before = yield* head(l1)
          yield* l1.mine()
          const after = yield* head(l1)

          assert.deepStrictEqual(mining, [true, false, null])
          assert.strictEqual(after.timestamp, before.timestamp + BigInt(12))
        }))

      it.effect("anvil itself discards fee and timestamp overrides and pending transactions", () =>
        Effect.gen(function*() {
          const { l1, revert, snapshot } = yield* setup
          const token = yield* snapshot
          const before = yield* head(l1)
          yield* rpc(l1, "anvil_setNextBlockBaseFeePerGas", [`0x${parseGwei("77").toString(16)}`])
          yield* rpc(l1, "evm_setNextBlockTimestamp", [Number(before.timestamp + BigInt(5000))])
          yield* rpc(l1, "evm_setAutomine", [false])
          yield* l1.use((client) => client.sendTransaction({ to: l1.accounts[1]!.address, value: BigInt(1) }))
          yield* revert(token)
          const pool = yield* l1.use((client) => client.getTxpoolStatus())
          yield* l1.mine()
          const next = yield* head(l1)

          assert.strictEqual(pool.pending, 0)
          assert.strictEqual(next.timestamp, before.timestamp + BigInt(12))
          assert.notStrictEqual(next.baseFeePerGas, parseGwei("77"))
        }))

      it.effect("a chain reset behind devnet's back makes the revert fail, never pass silently", () =>
        Effect.gen(function*() {
          const { l1, revert, snapshot } = yield* setup
          yield* l1.mine({ blocks: 3 })
          const token = yield* snapshot
          yield* rpc(l1, "anvil_reset", [])
          const error = yield* Effect.flip(revert(token))

          assert.include(["SnapshotNotFound", "IsolationFailed"], error.reason._tag)
        }))
    }
  )
})
