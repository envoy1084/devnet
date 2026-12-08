import * as Assert from "devnet/effect/Assert"
import type * as Chain from "devnet/effect/Chain"
import type * as DevnetError from "devnet/effect/DevnetError"
import type { DecodedRevert } from "devnet/viem"
import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"

import type { errorsAbi } from "../test/fixtures/contracts/errors.ts"

declare const l1: Chain.Handle
declare const errors: { readonly abi: typeof errorsAbi }
declare const call: Effect.Effect<bigint, DevnetError.DevnetError>

describe("Assert", () => {
  it("fails with DevnetError and needs nothing", () => {
    expect(Assert.revert(l1, call)).type.toBe<Effect.Effect<DecodedRevert, DevnetError.DevnetError>>()
    expect(Assert.revertWithCustomError(l1, call, errors, "Insufficient")).type.toBe<
      Effect.Effect<void, DevnetError.DevnetError>
    >()
  })

  it("knows the contract's errors", () => {
    expect(Assert.revertWithCustomError).type.not.toBeCallableWith(l1, call, errors, "Nope")
  })
})
