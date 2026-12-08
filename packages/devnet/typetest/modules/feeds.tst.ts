import { describe, expect, it } from "tstyche"

import { defineDevnet, ethereum } from "devnet"
import type { DevnetHandle } from "devnet/effect/internal/surface"
import { feeds } from "devnet/modules/feeds"

const Local = defineDevnet({
  chains: { l1: ethereum(), l2: ethereum() },
  modules: [
    feeds({ chains: ["l1"], feeds: { "ETH/USD": { decimals: 8, answer: 1n } } }),
    feeds({ chains: ["l2"], feeds: { "ETH/USD": { decimals: 8, answer: 1n } }, sequencer: { status: "up" } }).as(
      "l2Feeds"
    )
  ]
})
type Handle = DevnetHandle<typeof Local>
declare const devnet: Handle

describe("feeds", () => {
  it("types each feed under its pair", () => {
    expect(devnet.l1.feeds["ETH/USD"].read.latestRoundData()).type.toBe<
      Promise<readonly [bigint, bigint, bigint, bigint, bigint]>
    >()
    expect<keyof Handle["l1"]["contracts"]>().type.toBe<"ETH/USD">()
  })

  it("helpers take only declared pairs", () => {
    expect(devnet.l1.feeds.setPrice).type.toBeCallableWith("ETH/USD", 1n, { age: "1 hour" })
    expect(devnet.l1.feeds.setPrice).type.not.toBeCallableWith("BTC/USD", 1n)
  })

  it("has the sequencer helper only when a sequencer is declared", () => {
    expect<Handle["l1"]["feeds"]>().type.not.toHaveProperty("setSequencer")
    expect(devnet.l2.l2Feeds.setSequencer).type.toBeCallableWith("down")
    expect<keyof Handle["l2"]["contracts"]>().type.toBe<"ETH/USD" | "sequencer">()
  })
})
