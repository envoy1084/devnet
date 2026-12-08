import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import type { DevnetTypeError } from "devnet/effect/internal/typeError"
import { devnetTest } from "devnet/vitest"
import { describe, expect, it } from "tstyche"
import type { PrivateKeyAccount } from "viem/accounts"

class Local extends Devnet.make("typed").add({ app: Chain.ethereum(), pay: Chain.tempo() }) {}
class Clashing extends Devnet.make("clash").add({ task: Chain.ethereum() }) {}

describe("devnetTest", () => {
  it("types fixtures from the declaration", () => {
    const test = devnetTest(Local)

    test("typed", ({ app, pay, account, devnet }) => {
      expect(app.chainId).type.toBe<number>()
      expect(pay.tempo.fundFeeToken).type.toBeCallableWith({ to: account.address, amount: BigInt(1) })
      expect(account).type.toBe<PrivateKeyAccount>()
      expect(devnet.app).type.toBe(app)
    })
    test.isolated()("isolated", ({ app }) => {
      expect(app.name).type.toBe<"app">()
    })
  })

  it("rejects chains it does not have", () => {
    const test = devnetTest(Local)

    // @ts-expect-error Property 'missing' does not exist
    test("unknown", ({ missing }) => missing)
  })

  it("names a chain that collides with the test context", () => {
    expect(devnetTest(Clashing)).type.toBe<
      DevnetTypeError<"devnet: chain \"task\" is also a key of Vitest's test context; rename the chain">
    >()
  })
})
