import { createDevnet, defineDevnet, ethereum } from "devnet"
import { ChainClock, Devnet, type DevnetError } from "devnet/effect"
import type { ChainServiceId } from "devnet/effect/internal/surface"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"

const config = defineDevnet({ chains: { l1: ethereum() } })
class Local extends Devnet.make("local").add({ l1: ethereum() }) {}

describe("clock spans", () => {
  it("take durations, strings and objects, never a bare number", async () => {
    const devnet = await createDevnet(config)
    expect(devnet.clock.advance).type.toBeCallableWith("1 day")
    expect(devnet.clock.advance).type.toBeCallableWith(Duration.hours(2))
    expect(devnet.clock.advance).type.toBeCallableWith({ minutes: 5 })
    expect(devnet.clock.advance).type.not.toBeCallableWith(60)
    expect(devnet.clock.advance).type.not.toBeCallableWith(BigInt(60))
  })

  it("are the same type in the Effect API", () => {
    expect(ChainClock.advance).type.toBeCallableWith(Local, "1 day")
    expect(ChainClock.advance).type.not.toBeCallableWith(Local, 60)
    expect<ChainClock.Span>().type.not.toBeAssignableFrom(60)
  })
})

describe("one chain's clock", () => {
  it("names a declared chain only", async () => {
    const devnet = await createDevnet(config)
    expect(devnet.clock.advance).type.toBeCallableWith("1 day", { chain: "l1" })
    expect(devnet.clock.warp).type.not.toBeCallableWith(BigInt(1), { chain: "l2" })
    expect(ChainClock.advance).type.toBeCallableWith(Local, "1 day", { chain: "l1" })
    expect(ChainClock.warp).type.not.toBeCallableWith(Local, BigInt(1), { chain: "l2" })
  })

  it("is on the chain handle of both APIs", async () => {
    const devnet = await createDevnet(config)
    expect(devnet.l1.clock.advance("1 day")).type.toBe<Promise<bigint>>()
    expect(devnet.l1.clock.warp).type.toBeCallableWith(new Date())
    expect(Devnet.chain(Local, "l1").pipe(Effect.flatMap((l1) => l1.clock.now()))).type.toBe<
      Effect.Effect<bigint, DevnetError.DevnetError, ChainServiceId<"local", "l1">>
    >()
  })
})
