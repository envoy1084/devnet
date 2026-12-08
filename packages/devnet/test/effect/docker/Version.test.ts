import { assert, describe, it } from "@effect/vitest"
import { negotiate } from "devnet/effect/internal/docker/version"
import * as Result from "effect/Result"

describe("Docker API version", () => {
  it("speaks the server's version, at most 1.47, and refuses servers below 1.41", () => {
    assert.deepStrictEqual(negotiate({ apiVersion: "1.56", minApiVersion: "1.40" }, undefined), Result.succeed("1.47"))
    assert.deepStrictEqual(negotiate({ apiVersion: "1.43", minApiVersion: "1.24" }, undefined), Result.succeed("1.43"))
    assert.isTrue(Result.isFailure(negotiate({ apiVersion: "1.40", minApiVersion: "1.12" }, undefined)))
    // A server whose minimum is above what devnet would speak cannot be used.
    assert.isTrue(Result.isFailure(negotiate({ apiVersion: "1.47", minApiVersion: "1.48" }, undefined)))
  })

  it("uses a pinned version as is", () => {
    assert.deepStrictEqual(negotiate({ apiVersion: "1.56", minApiVersion: "1.40" }, "1.44"), Result.succeed("1.44"))
  })
})
