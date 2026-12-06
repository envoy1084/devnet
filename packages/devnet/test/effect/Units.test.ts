import { assert, describe, it } from "@effect/vitest"
import * as Units from "devnet/effect/Units"

describe("Units", () => {
  it("Seconds accepts positive finite numbers, fractions included", () => {
    assert.strictEqual(Units.Seconds(0.5), 0.5)
    assert.isFalse(Units.Seconds.is(0))
    assert.isFalse(Units.Seconds.is(-1))
    assert.isFalse(Units.Seconds.is(Number.POSITIVE_INFINITY))
    assert.throws(() => Units.Seconds(0))
  })

  it("Millis accepts whole non-negative numbers", () => {
    assert.strictEqual(Units.Millis(0), 0)
    assert.isFalse(Units.Millis.is(1.5))
    assert.isFalse(Units.Millis.is(-1))
  })

  it("Ether accepts whole ether that fits in 64 bits", () => {
    assert.strictEqual(Units.Ether(BigInt(10_000)), BigInt(10_000))
    assert.isTrue(Units.Ether.is(BigInt(2) ** BigInt(64) - BigInt(1)))
    assert.isFalse(Units.Ether.is(BigInt(2) ** BigInt(64)))
    assert.isFalse(Units.Ether.is(BigInt(-1)))
  })

  it("Wei accepts non-negative amounts", () => {
    assert.strictEqual(Units.Wei(BigInt(0)), BigInt(0))
    assert.isFalse(Units.Wei.is(BigInt(-1)))
  })
})
