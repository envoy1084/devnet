import { assert, describe, it } from "@effect/vitest"
import { entryPoints } from "devnet/effect/internal/bundler/entryPoints"
import { makeCompliance } from "devnet/effect/internal/bundler/erc7562/admission"
import { defaultLimits } from "devnet/effect/internal/bundler/erc7562/reputation"
import { empty, type Entry, type State } from "devnet/effect/internal/bundler/mempool"
import * as Effect from "effect/Effect"
import * as Ref from "effect/Ref"
import { type Hex, pad, toHex } from "viem"

import { fakeChain } from "./fakeChain.ts"

const entryPoint = entryPoints["0.7"]
const address = (index: number) => pad(toHex(0xb0 + index), { size: 20 }) as Hex

// An admitted op of `sender` whose validation used associated storage in `associated`.
const entryOf = (sender: Hex, associated: ReadonlyArray<Hex>, arrival: number): Entry => ({
  op: {
    sender,
    nonce: BigInt(0),
    callData: "0x",
    callGasLimit: BigInt(1),
    verificationGasLimit: BigInt(1),
    preVerificationGas: BigInt(1),
    maxFeePerGas: BigInt(1),
    maxPriorityFeePerGas: BigInt(1),
    signature: "0x"
  },
  entryPoint,
  hash: pad(toHex(arrival + 1)),
  validAfter: BigInt(0),
  validUntil: BigInt(0),
  arrival,
  admitted: {
    staked: { account: false, factory: false, paymaster: false, aggregator: false },
    associated,
    block: BigInt(1),
    codeHashes: [],
    contextSize: 0
  }
})

const select = Effect.fnUntraced(function*(bundle: ReadonlyArray<Entry>) {
  const now = yield* Ref.make(BigInt(1_700_000_000))
  const hooks = yield* makeCompliance({
    client: fakeChain(now),
    state: yield* Ref.make<State>(empty("manual")),
    compliance: {} as never,
    limits: defaultLimits,
    tracking: true,
    entryPointOf: () => Effect.succeed(entryPoint)
  })
  return (yield* hooks.throttle(entryPoint, bundle)).map((entry) => entry.op.sender)
})

describe("bundle selection", () => {
  it.effect("STO-041: an op using associated storage in another bundled op's sender waits for a later bundle", () =>
    Effect.gen(function*() {
      const [a, b, c] = [address(1), address(2), address(3)]
      const first = yield* select([entryOf(a, [], 0), entryOf(b, [a], 1), entryOf(c, [], 2)])
      const later = yield* select([entryOf(b, [a], 1), entryOf(c, [], 2)])
      // The other way round: an op whose sender an earlier bundled op's storage use reaches.
      const reached = yield* select([entryOf(a, [b], 0), entryOf(b, [], 1)])

      assert.deepStrictEqual(first, [a, c])
      assert.deepStrictEqual(later, [b, c])
      assert.deepStrictEqual(reached, [a])
    }))
})
