import { createDevnet, defineDevnet, ethereum } from "devnet"
import { ChainClock, Devnet } from "devnet/effect"
import * as Duration from "effect/Duration"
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
