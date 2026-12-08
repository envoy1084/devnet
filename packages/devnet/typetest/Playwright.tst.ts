import { mergeTests, test as base } from "@playwright/test"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { devnetTest, type TestWallet } from "devnet/playwright"
import { describe, expect, it } from "tstyche"
import type { PrivateKeyAccount } from "viem/accounts"

class Local extends Devnet.make("typed").add({ app: Chain.ethereum({ chainId: 8453 }), pay: Chain.tempo() }) {}

describe("devnetTest (Playwright)", () => {
  it("types fixtures from the declaration", () => {
    const test = devnetTest(Local, { wallet: { chain: "pay" } })

    test("typed", async ({ account, devnet, page, wallet }) => {
      expect(devnet.app.chainId).type.toBe<8453>()
      expect(account).type.toBe<PrivateKeyAccount>()
      expect(wallet).type.toBe<TestWallet<"app" | "pay">>()
      expect(page.goto).type.toBeCallableWith("/")
      expect(wallet.switchChain).type.toBeCallableWith("app")
      expect(wallet.switchChain).type.not.toBeCallableWith("nope")
    })
  })

  it("rejects an unknown wallet chain", () => {
    // @ts-expect-error Type '"nope"' is not assignable
    devnetTest(Local, { wallet: { chain: "nope" } })
  })

  it("merges with other fixtures", () => {
    // oxlint-disable-next-line no-empty-pattern
    const extra = base.extend<{ readonly greeting: string }>({ greeting: async ({}, use) => use("hi") })
    const test = mergeTests(devnetTest(Local), extra)

    test("merged", async ({ devnet, greeting }) => {
      expect(greeting).type.toBe<string>()
      expect(devnet.pay.name).type.toBe<"pay">()
    })
  })
})
