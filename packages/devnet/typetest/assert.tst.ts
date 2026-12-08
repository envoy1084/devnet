import { anyValue, emitWithArgs, revertWithCustomError, revertWithCustomErrorWithArgs } from "devnet/assert"
import { describe, expect, it } from "tstyche"
import type { Client } from "viem"

import type { counterAbi } from "../test/fixtures/contracts/counter.ts"
import type { errorsAbi } from "../test/fixtures/contracts/errors.ts"

declare const client: Client
declare const call: Promise<unknown>
declare const errors: { readonly abi: typeof errorsAbi }
declare const counter: { readonly abi: typeof counterAbi }

describe("devnet/assert", () => {
  it("knows the contract's error names and their argument types", () => {
    expect(revertWithCustomError).type.toBeCallableWith(client, call, errors, "Insufficient")
    expect(revertWithCustomError).type.not.toBeCallableWith(client, call, errors, "Nope")
    expect(revertWithCustomErrorWithArgs).type.toBeCallableWith(client, call, errors, "Insufficient", [
      BigInt(1),
      anyValue
    ])
    expect(revertWithCustomErrorWithArgs).type.not.toBeCallableWith(client, call, errors, "Insufficient", [
      "1",
      BigInt(2)
    ])
  })

  it("knows the contract's events and their decoded arguments", () => {
    expect(emitWithArgs).type.toBeCallableWith(client, call as never, counter, "Incremented", { count: BigInt(1) })
    expect(emitWithArgs).type.not.toBeCallableWith(client, call as never, counter, "Decremented", {})
    expect(emitWithArgs).type.not.toBeCallableWith(client, call as never, counter, "Incremented", { count: "1" })
  })
})
