import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as ChainClock from "devnet/effect/ChainClock"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import type { Hex } from "viem"
import { entryPoint07Address, formatUserOperationRequest, type UserOperation } from "viem/account-abstraction"

import { anvilServices } from "../../../anvil.test-utils.ts"
import { aaContracts } from "../bundler.test-utils.ts"
import type { Case } from "./cases.ts"
import { deployProbes, operationFor, type Probes, rejectionOf } from "./probes.ts"

class Local extends Devnet.make("erc7562-reputation").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const sponsored = (staked: boolean): Case => ({ action: "", entity: "paymaster", staked, expect: "ok" })

// A full-mode bundler on a fresh snapshot of the chain, reverted afterwards.
const withFull = Effect.fnUntraced(function*<A, E, R>(
  options: Partial<DevBundler.Options>,
  body: (bundler: DevBundler.Service, l1: Chain.Handle<"l1", any>, probes: Probes) => Effect.Effect<A, E, R>
) {
  const l1 = yield* Devnet.chain(Local, "l1")
  yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
  const probes = yield* deployProbes(l1)
  const bundler = yield* DevBundler.make({ rpc: l1, validation: "full", bundling: "manual", http: false, ...options })
  return yield* body(bundler, l1, probes)
}, Effect.scoped)

const send = (bundler: DevBundler.Service, op: UserOperation) =>
  Effect.exit(bundler.request({
    method: "eth_sendUserOperation",
    params: [formatUserOperationRequest(op), entryPoint07Address]
  }))

const byAddress = (entries: ReadonlyArray<DevBundler.ReputationEntry>, address: Hex) =>
  entries.find((entry) => entry.address.toLowerCase() === address.toLowerCase())

describe("ERC-7562 reputation", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("counts opsSeen at admission and opsIncluded when its bundle lands", () =>
        withFull({}, (bundler, l1, probes) =>
          Effect.gen(function*() {
            const op = yield* operationFor(l1, probes, sponsored(true), BigInt(1))
            yield* send(bundler, op)
            const queued = yield* bundler.reputation.dump(entryPoint07Address)
            yield* bundler.flush
            const landed = yield* bundler.reputation.dump(entryPoint07Address)

            assert.deepInclude(byAddress(queued, probes.paymasters.staked), {
              opsSeen: 1,
              opsIncluded: 0,
              status: "ok"
            })
            // An unstaked sender has no reputation: UREP-010 limits it instead.
            assert.isUndefined(byAddress(queued, op.sender))
            assert.deepInclude(byAddress(landed, probes.paymasters.staked), { opsSeen: 1, opsIncluded: 1 })
          })))

      it.effect("decays by 23/24 per hour of chain time: banned, then throttled after a day, then ok after four", () =>
        withFull({}, (bundler, _l1, probes) =>
          Effect.gen(function*() {
            const paymaster = probes.paymasters.unstaked
            yield* bundler.reputation.set([{ address: paymaster, opsSeen: 1000, opsIncluded: 0 }], entryPoint07Address)
            const read = Effect.map(bundler.reputation.dump(entryPoint07Address), (entries) =>
              byAddress(entries, paymaster))
            const start = yield* read
            yield* ChainClock.advance(Local, "1 hour")
            const hour = yield* read
            yield* ChainClock.advance(Local, "23 hours")
            const day = yield* read
            yield* ChainClock.advance(Local, "3 days")
            const days = yield* read

            assert.deepInclude(start, { opsSeen: 1000, status: "banned" })
            assert.deepInclude(hour, { opsSeen: 958, status: "banned" })
            assert.deepInclude(day, { opsSeen: 353, status: "throttled" })
            assert.deepInclude(days, { opsSeen: 6, status: "ok" })
          })))

      it.effect("GREP-010: refuses a banned paymaster with -32504", () =>
        withFull({}, (bundler, l1, probes) =>
          Effect.gen(function*() {
            yield* bundler.reputation.set(
              [{ address: probes.paymasters.staked, opsSeen: 1000, opsIncluded: 0 }],
              entryPoint07Address
            )
            const refused = rejectionOf(
              yield* send(bundler, yield* operationFor(l1, probes, sponsored(true), BigInt(2)))
            )

            assert.strictEqual(refused?.code, -32504)
            assert.strictEqual(
              refused?.reason,
              `paymaster ${probes.paymasters.staked.toLowerCase()} is banned (GREP-010)`
            )
          })))

      it.effect("GREP-020: a throttled paymaster keeps four ops in the mempool, for ten blocks", () =>
        withFull({}, (bundler, l1, probes) =>
          Effect.gen(function*() {
            yield* bundler.reputation.set(
              [{ address: probes.paymasters.staked, opsSeen: 200, opsIncluded: 0 }],
              entryPoint07Address
            )
            const results = yield* Effect.forEach(
              [3, 4, 5, 6, 7],
              (salt) =>
                Effect.flatMap(operationFor(l1, probes, sponsored(true), BigInt(salt)), (op) => send(bundler, op))
            )
            yield* l1.mine({ blocks: 11 })
            const bundles = yield* bundler.flush

            assert.deepStrictEqual(results.slice(0, 4).map(Exit.isSuccess), [true, true, true, true])
            assert.strictEqual(rejectionOf(results[4]!)?.code, -32504)
            assert.include(rejectionOf(results[4]!)?.reason, "is throttled (GREP-020)")
            assert.deepStrictEqual(bundles, [])
            assert.deepStrictEqual(yield* bundler.dumpMempool(), [])
          })))

      it.effect("GREP-010: ops of a paymaster banned after their admission leave the mempool at the next bundle", () =>
        withFull({}, (bundler, l1, probes) =>
          Effect.gen(function*() {
            const hash = yield* bundler.request({
              method: "eth_sendUserOperation",
              params: [
                formatUserOperationRequest(yield* operationFor(l1, probes, sponsored(true), BigInt(40))),
                entryPoint07Address
              ]
            })
            yield* bundler.reputation.set(
              [{ address: probes.paymasters.staked, opsSeen: 1000, opsIncluded: 0 }],
              entryPoint07Address
            )
            const bundles = yield* bundler.flush
            const status = yield* bundler.request({ method: "pimlico_getUserOperationStatus", params: [hash] })

            assert.deepStrictEqual(bundles, [])
            assert.deepInclude(status, { status: "rejected" })
          })))

      it.effect("UREP-020: an unstaked paymaster keeps ten ops in the mempool", () =>
        withFull({}, (bundler, l1, probes) =>
          Effect.gen(function*() {
            const results = yield* Effect.forEach(
              Array.from({ length: 11 }, (_, index) => index + 10),
              (salt) =>
                Effect.flatMap(operationFor(l1, probes, sponsored(false), BigInt(salt)), (op) => send(bundler, op))
            )

            assert.isTrue(results.slice(0, 10).every(Exit.isSuccess))
            assert.strictEqual(rejectionOf(results[10]!)?.code, -32505)
            assert.include(rejectionOf(results[10]!)?.reason, "(UREP-020)")
          })))

      it.effect("a revert restores reputation; clearState clears it, clearMempool keeps it", () =>
        withFull({}, (bundler, l1, probes) =>
          Effect.gen(function*() {
            const token = yield* bundler.participant.snapshot
            yield* send(bundler, yield* operationFor(l1, probes, sponsored(true), BigInt(30)))
            const counted = yield* bundler.reputation.dump(entryPoint07Address)
            yield* bundler.participant.revert(token)
            const reverted = yield* bundler.reputation.dump(entryPoint07Address)
            yield* send(bundler, yield* operationFor(l1, probes, sponsored(true), BigInt(31)))
            yield* bundler.request({ method: "debug_bundler_clearMempool" })
            const kept = yield* bundler.reputation.dump(entryPoint07Address)
            yield* bundler.request({ method: "debug_bundler_clearState" })
            const cleared = yield* bundler.reputation.dump(entryPoint07Address)

            assert.isAbove(counted.length, 0)
            assert.deepStrictEqual(reverted, [])
            assert.isAbove(kept.length, 0)
            assert.deepStrictEqual(cleared, [])
          })))

      it.effect("getStakeStatus reads the EntryPoint; setConfiguration moves the thresholds", () =>
        withFull({}, (bundler, _l1, probes) =>
          Effect.gen(function*() {
            const status = (address: Hex) =>
              bundler.request({ method: "debug_bundler_getStakeStatus", params: [address, entryPoint07Address] })
            const staked = yield* status(probes.paymasters.staked)
            const unstaked = yield* status(probes.paymasters.unstaked)
            yield* bundler.request({
              method: "debug_bundler_setConfiguration",
              params: [{ minUnstakeDelay: "0x15181" }]
            })
            const stricter = yield* status(probes.paymasters.staked)
            const unknown = rejectionOf(
              yield* Effect.exit(
                bundler.request({ method: "debug_bundler_setConfiguration", params: [{ maxBundleGas: 1 }] })
              )
            )

            assert.deepStrictEqual(staked, {
              stakeInfo: { addr: probes.paymasters.staked, stake: "1000000000000000000", unstakeDelaySec: "86400" },
              isStaked: true
            })
            assert.deepInclude(unstaked, { isStaked: false })
            assert.deepInclude(stricter, { isStaked: false })
            assert.strictEqual(unknown?.code, -32602)
          })))
    }
  )
})
