import { assert, describe, it } from "@effect/vitest"
import { hashOf } from "devnet/effect/internal/bundler/codec"
import { entryPoints } from "devnet/effect/internal/bundler/entryPoints"
import { makeCompliance } from "devnet/effect/internal/bundler/erc7562/admission"
import type { Checked } from "devnet/effect/internal/bundler/erc7562/check"
import { entitiesOf } from "devnet/effect/internal/bundler/erc7562/mempoolRules"
import { countersOf, defaultLimits, statusOf } from "devnet/effect/internal/bundler/erc7562/reputation"
import { BundlerRpcError } from "devnet/effect/internal/bundler/errors"
import { add, empty, nextBundle, remove, replacedBy, type State } from "devnet/effect/internal/bundler/mempool"
import * as Effect from "effect/Effect"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import { createClient, custom, type Hex, numberToHex, pad, toHex } from "viem"
import type { UserOperation } from "viem/account-abstraction"

import { admit, countersAt, emptyModel, include, type Model, setSeen, status } from "./model.ts"

const entryPoint = entryPoints["0.7"]
// Four addresses, each a sender in some ops and a paymaster in others, so STO-040 gets exercised.
const addresses = [1, 2, 3, 4].map((index) => pad(toHex(0xa0 + index), { size: 20 })) as ReadonlyArray<Hex>
const start = BigInt(1_700_000_000)
const bundleSize = 4

const index = (maximum: number) => Schema.Int.check(Schema.isBetween({ minimum: 0, maximum }))
const Command = Schema.Union([
  Schema.TaggedStruct("add", {
    sender: index(3),
    key: index(1),
    seq: index(2),
    fee: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 30 })),
    paymaster: Schema.Int.check(Schema.isBetween({ minimum: -1, maximum: 3 })),
    stakedSender: Schema.Boolean,
    stakedPaymaster: Schema.Boolean
  }),
  Schema.TaggedStruct("include", {}),
  Schema.TaggedStruct("advance", { hours: index(30) }),
  Schema.TaggedStruct("setSeen", {
    address: index(3),
    seen: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1_200 }))
  }),
  Schema.TaggedStruct("snapshot", {}),
  Schema.TaggedStruct("revert", {}),
  Schema.TaggedStruct("clearState", {})
])
type Command = typeof Command.Type
type AddCommand = Extract<Command, { readonly _tag: "add" }>

const operationOf = (command: AddCommand): UserOperation<"0.7"> => ({
  sender: addresses[command.sender]!,
  nonce: (BigInt(command.key) << BigInt(64)) | BigInt(command.seq),
  callData: "0x",
  callGasLimit: BigInt(1),
  verificationGasLimit: BigInt(1),
  preVerificationGas: BigInt(1),
  maxFeePerGas: BigInt(command.fee) * BigInt(1_000_000_000),
  maxPriorityFeePerGas: BigInt(command.fee) * BigInt(100_000_000),
  signature: "0x",
  ...(command.paymaster < 0 ? {} : {
    paymaster: addresses[command.paymaster]!,
    paymasterVerificationGasLimit: BigInt(1),
    paymasterPostOpGasLimit: BigInt(1),
    paymasterData: "0x" as Hex
  })
})

// The chain the hooks read: a clock the test moves, and paymasters with deposits that cover anything.
const chainAt = (now: Ref.Ref<bigint>) =>
  createClient({
    transport: custom({
      request: async ({ method }) => {
        if (method === "eth_getBlockByNumber") {
          const time = Effect.runSync(Ref.get(now))
          return { number: "0x1", timestamp: numberToHex(time), baseFeePerGas: "0x1", gasLimit: "0x1c9c380" }
        }
        if (method === "eth_call") return pad(toHex(BigInt(10) ** BigInt(30)))
        throw new Error(`unexpected ${method}`)
      }
    })
  })

const projection = (state: State) =>
  state.entries
    .map((entry) => `${addresses.indexOf(entry.op.sender)}:${entry.op.nonce}:${entry.op.maxFeePerGas}`)
    .sort()

const modelProjection = (model: Model) =>
  model.ops
    .map((op) => `${op.sender}:${(BigInt(op.key) << BigInt(64)) | BigInt(op.seq)}:${op.maxFee}`)
    .sort()

describe("mempool and reputation properties", () => {
  it.effect.prop(
    "the implementation follows the model, and the invariants hold after every command",
    { commands: Schema.Array(Command).check(Schema.isMaxLength(40)) },
    ({ commands }) =>
      Effect.gen(function*() {
        const now = yield* Ref.make(start)
        const state = yield* Ref.make<State>(empty("manual"))
        const hooks = yield* makeCompliance({
          client: chainAt(now),
          state,
          compliance: {} as never,
          limits: defaultLimits,
          tracking: true,
          entryPointOf: () => Effect.succeed(entryPoint)
        })
        let model = emptyModel(start)
        const snapshots: Array<{ readonly state: State; readonly model: Model }> = []

        for (const command of commands) {
          switch (command._tag) {
            case "add": {
              const op = operationOf(command)
              const staked = {
                account: command.stakedSender,
                factory: false,
                paymaster: command.stakedPaymaster,
                aggregator: false
              }
              const checked = {
                staked,
                associated: [],
                visited: [],
                aggregation: undefined,
                result: { paymasterContext: "0x" }
              } as unknown as Checked
              const current = yield* Ref.get(state)
              const replaced = replacedBy(current, entryPoint, op)
              const admitted = yield* Effect.result(hooks.admit(entryPoint, op, checked, replaced))
              let accepted = false
              if (admitted._tag === "Success") {
                // The engine's enqueue: the sender limit (off for a staked sender), then opsSeen.
                const added = add(current, {
                  op,
                  entryPoint,
                  hash: hashOf(op, entryPoint, 1),
                  validAfter: BigInt(0),
                  validUntil: BigInt(0),
                  admitted: admitted.success
                }, { maxPerSender: command.stakedSender ? Number.POSITIVE_INFINITY : 4, bumpPercent: 10 })
                if (!(added instanceof BundlerRpcError)) {
                  yield* Ref.set(state, added)
                  yield* hooks.seen(entryPoint, op, replaced)
                  accepted = true
                }
              }
              const expected = admit(model, {
                sender: command.sender,
                key: command.key,
                seq: command.seq,
                maxFee: op.maxFeePerGas,
                priorityFee: op.maxPriorityFeePerGas,
                paymaster: command.paymaster < 0 ? undefined : command.paymaster,
                stakedSender: command.stakedSender,
                stakedPaymaster: command.stakedPaymaster
              })
              assert.strictEqual(accepted, expected.accepted, JSON.stringify(command))
              model = expected.model
              break
            }
            case "include": {
              const selected = nextBundle(yield* Ref.get(state), entryPoint, yield* Ref.get(now), bundleSize).bundle
              // Selection: within the bundle size, one op per sender and key.
              assert.isAtMost(selected.length, bundleSize)
              const keys = selected.map((entry) => `${entry.op.sender}:${entry.op.nonce >> BigInt(64)}`)
              assert.strictEqual(new Set(keys).size, keys.length)
              const kept = yield* hooks.throttle(entryPoint, selected)
              yield* Ref.update(state, (current) =>
                remove(
                  current,
                  kept.map((entry) => [entry.hash, { _tag: "submitted", transactionHash: "0x" }] as const)
                ))
              yield* hooks.included(
                entryPoint,
                kept.map((entry) => entry.op)
              )
              const expected = include(model, bundleSize)
              assert.strictEqual(kept.length, expected.included)
              model = expected.model
              break
            }
            case "advance": {
              const reputation = (yield* Ref.get(state)).reputation
              const before = addresses.map((address) => countersOf(reputation, entryPoint.address, address, model.now))
              yield* Ref.update(now, (time) => time + BigInt(command.hours) * BigInt(3600))
              model = { ...model, now: model.now + BigInt(command.hours) * BigInt(3600) }
              const after = addresses.map((address) => countersOf(reputation, entryPoint.address, address, model.now))
              // Decay never raises a counter.
              for (const [position, counters] of after.entries()) {
                assert.isAtMost(counters.opsSeen, before[position]!.opsSeen)
                assert.isAtMost(counters.opsIncluded, before[position]!.opsIncluded)
              }
              break
            }
            case "setSeen": {
              yield* hooks.handlers["debug_bundler_setReputation"]!([
                [{ address: addresses[command.address], opsSeen: command.seen, opsIncluded: 0 }],
                entryPoint.address
              ])
              model = setSeen(model, command.address, command.seen)
              break
            }
            case "snapshot":
              snapshots.push({ state: yield* Ref.get(state), model })
              break
            case "revert": {
              const snapshot = snapshots.pop()
              if (snapshot === undefined) break
              yield* Ref.set(state, snapshot.state)
              model = snapshot.model
              // A revert restores the exact state.
              assert.strictEqual(yield* Ref.get(state), snapshot.state)
              break
            }
            case "clearState":
              yield* Ref.update(state, (current) => ({ ...empty(current.bundling), arrivals: current.arrivals }))
              model = { ...emptyModel(model.now), arrivals: model.arrivals }
              break
          }

          const current = yield* Ref.get(state)
          // The mempool and reputation equal the model's.
          assert.deepStrictEqual(projection(current), modelProjection(model), JSON.stringify(command))
          for (const [position, address] of addresses.entries()) {
            const { included, seen } = countersAt(model, position)
            assert.deepStrictEqual(
              countersOf(current.reputation, entryPoint.address, address, model.now),
              { opsSeen: seen, opsIncluded: included },
              `${address} after ${JSON.stringify(command)}`
            )
          }
          // One op per sender and nonce; at most four per unstaked sender.
          const nonces = current.entries.map((entry) => `${entry.op.sender}:${entry.op.nonce}`)
          assert.strictEqual(new Set(nonces).size, nonces.length)
          for (const address of addresses) {
            const own = current.entries.filter((entry) => entry.op.sender === address)
            if (own.every((entry) => entry.admitted?.staked.account !== true)) assert.isAtMost(own.length, 4)
          }
          // STO-040: no op's paymaster is another op's sender.
          for (const entry of current.entries) {
            const otherSenders = new Set(
              current.entries.filter((other) => other !== entry).map((other) => other.op.sender.toLowerCase())
            )
            for (const entity of entitiesOf(entry.op)) {
              if (entity.role !== "account") assert.isFalse(otherSenders.has(entity.address), "STO-040")
            }
          }
          // Every entity's standing matches the model's.
          for (const [position, address] of addresses.entries()) {
            assert.strictEqual(
              statusOf(countersOf(current.reputation, entryPoint.address, address, model.now), defaultLimits),
              status(model, position),
              `status of ${address}`
            )
          }
        }
      }),
    { timeout: 60_000, arbitrary: { runs: 300 } }
  )
})
