import type * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import type * as DevnetError from "devnet/effect/DevnetError"
import type * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import { describe, expect, it } from "tstyche"

declare const l1: Chain.Handle<"l1", any>

describe("DevBundler", () => {
  it("make needs only a scope", () => {
    expect(DevBundler.make({ rpc: l1 })).type.toBe<
      Effect.Effect<DevBundler.Service, DevnetError.DevnetError, Scope.Scope>
    >()
    expect(DevBundler.make({ rpc: { url: "http://127.0.0.1:8545" }, http: false })).type.toBe<
      Effect.Effect<DevBundler.Service, DevnetError.DevnetError, Scope.Scope>
    >()
  })

  it("refuses unknown modes and versions", () => {
    expect(DevBundler.make).type.not.toBeCallableWith({ rpc: l1, bundling: "eager" })
    expect(DevBundler.make).type.not.toBeCallableWith({ rpc: l1, entryPoints: ["0.5"] })
    expect(DevBundler.make).type.not.toBeCallableWith({ rpc: l1, http: true })
  })

  it("serves an optional url", () => {
    expect<DevBundler.Service["url"]>().type.toBe<string | undefined>()
  })
})
