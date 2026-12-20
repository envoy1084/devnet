import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import type * as Layer from "effect/Layer"
import { describe, expect, it } from "tstyche"
import type { PrivateKeyAccount } from "viem/accounts"

class Local extends Devnet.make("typed-effect").add({ l1: Chain.ethereum() }) {}

describe("DevnetTest", () => {
  it("gives the block the devnet's services, and TestAccount inside isolated", () => {
    DevnetTest.layer(Local)("block", (block) => {
      expect(block).type.not.toHaveProperty("live")
      block.effect("chain", () => Effect.asVoid(Devnet.chain(Local, "l1")))
      block.layer(DevnetTest.isolated(Local), { buildPerTest: true })((inner) => {
        inner.effect("account", () =>
          Effect.gen(function*() {
            expect(yield* DevnetTest.TestAccount).type.toBe<PrivateKeyAccount>()
          }))
      })
    })
  })

  it("gives every test of an isolating block a TestAccount", () => {
    DevnetTest.layer(Local, { isolate: true })("block", (block) => {
      block.effect("account", () =>
        Effect.gen(function*() {
          expect(yield* DevnetTest.TestAccount).type.toBe<PrivateKeyAccount>()
        }))
    })
  })

  it("needs the devnet's services for isolated", () => {
    expect(DevnetTest.isolated(Local)).type.toBeAssignableTo<
      Layer.Layer<DevnetTest.TestAccount, unknown, Devnet.Services<typeof Local>>
    >()
  })
})
