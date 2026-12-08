import { assert, describe, it } from "@effect/vitest"
import { installProvider } from "devnet/playwright/internal/provider"
import * as Vm from "node:vm"

const arg = {
  binding: "__devnetWallet",
  sink: "__devnetWalletEmit",
  info: { uuid: "uuid", name: "Devnet", icon: "data:,", rdns: "local.devnet.wallet" },
  eip6963: true,
  windowEthereum: true
}

describe("page provider", () => {
  // Playwright sends the function's source to the page: it may use only `window`, `arg` and page globals.
  it("is self-contained, announces itself and maps binding errors to provider errors", async () => {
    const window = new EventTarget() as EventTarget & Record<string, unknown>
    const calls: Array<{ readonly method: string }> = []
    window["__devnetWallet"] = async (request: { readonly method: string }) => {
      calls.push(request)
      return request.method === "eth_chainId"
        ? { result: "0x7a69" }
        : { error: { code: 4200, message: "unsupported", data: "0x" } }
    }
    const announced: Array<unknown> = []
    window.addEventListener("eip6963:announceProvider", (event) => announced.push((event as CustomEvent).detail))
    let initialized = false
    window.addEventListener("ethereum#initialized", () => (initialized = true))

    Vm.runInNewContext(`(${installProvider.toString()})(arg)`, { window, arg, CustomEvent, Event })

    const provider = window["ethereum"] as {
      readonly request: (call: { readonly method: string }) => Promise<unknown>
      readonly on: (event: string, listener: (payload: unknown) => void) => void
    }
    assert.isTrue(initialized)
    assert.strictEqual(announced.length, 1)
    window.dispatchEvent(new Event("eip6963:requestProvider"))
    assert.strictEqual(announced.length, 2)
    assert.strictEqual(announced[0], announced[1])
    assert.strictEqual((announced[0] as { readonly provider: unknown }).provider, provider)
    assert.isTrue(Object.isFrozen(announced[0]))

    assert.strictEqual(await provider.request({ method: "eth_chainId" }), "0x7a69")
    const failure = await provider.request({ method: "eth_sign" }).catch((error: unknown) => error)
    assert.deepInclude(failure as object, { code: 4200, data: "0x", message: "unsupported" })

    const received: Array<unknown> = []
    provider.on("chainChanged", (payload) => received.push(payload))
    ;(window["__devnetWalletEmit"] as (event: string, payload: unknown) => void)("chainChanged", "0x1")
    assert.deepStrictEqual(received, ["0x1"])
    assert.notInclude(Object.keys(window), "__devnetWalletEmit")
  })
})
