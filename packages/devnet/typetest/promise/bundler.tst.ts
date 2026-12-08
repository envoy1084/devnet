import { createDevBundler, type DevBundlerHandle } from "devnet/bundler"
import { describe, expect, it } from "tstyche"

describe("createDevBundler", () => {
  it("takes a URL or a chain with an rpcUrl", () => {
    expect(createDevBundler({ rpc: "http://127.0.0.1:8545" })).type.toBe<Promise<DevBundlerHandle>>()
    expect(createDevBundler).type.toBeCallableWith({ rpc: { rpcUrl: "http://127.0.0.1:8545" }, bundling: "manual" })
    expect(createDevBundler).type.not.toBeCallableWith({ rpc: 8545 })
  })

  it("is async disposable", () => {
    expect<DevBundlerHandle>().type.toBeAssignableTo<AsyncDisposable>()
  })
})
