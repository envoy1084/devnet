import { assert, describe, it } from "@effect/vitest"
import { route } from "devnet/effect/internal/bundler/router"

const bundlers = [
  { entryPoint: "0x0000000071727De22E5E9d8BAf0edAc6f37da032", url: () => "http://127.0.0.1:1" },
  { entryPoint: "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108", url: () => "http://127.0.0.1:2" }
]

describe("bundler router", () => {
  it("sends a call to the bundler of the EntryPoint it names, in any letter case", () => {
    const target = route(bundlers, {
      method: "eth_sendUserOperation",
      params: [{}, "0x4337084d9e255ff0702461cf8895ce9e3b5ff108"]
    })

    assert.strictEqual(target.kind === "one" && target.bundler.url(), "http://127.0.0.1:2")
  })

  it("fans lookups and debug calls out, answers the EntryPoints itself, and defaults to the first", () => {
    assert.strictEqual(route(bundlers, { method: "eth_getUserOperationReceipt", params: ["0x01"] }).kind, "first-found")
    assert.strictEqual(route(bundlers, { method: "debug_bundler_clearState" }).kind, "everyone")
    assert.strictEqual(route(bundlers, { method: "eth_supportedEntryPoints" }).kind, "union")
    const fallback = route(bundlers, { method: "eth_chainId" })
    assert.strictEqual(fallback.kind === "one" && fallback.bundler.url(), "http://127.0.0.1:1")
  })
})
