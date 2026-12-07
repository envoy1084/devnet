import { type CallOptions, createDevnet, defineDevnet, type DevnetHandle, ethereum, opStack } from "devnet"
import type * as Devnet from "devnet/effect/Devnet"
import type { EffectChain, Parity, PromiseChain } from "devnet/effect/internal/surface"
import * as Module from "devnet/effect/Module"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"

import { sidecar } from "../../test/fixtures/sidecarModule.fixture.ts"

// The Promise form of an Effect member without parameters.
type Promised<E> = E extends Effect.Effect<infer A, any, any> ? (options?: CallOptions) => Promise<A> : never

const local = defineDevnet({
  id: "local",
  chains: { l1: ethereum(), op: opStack({ parent: "l1" }) },
  modules: [sidecar({ chains: ["op"] })]
})
type Local = typeof local
declare const devnet: DevnetHandle<Local>

describe("DevnetHandle", () => {
  it("mirrors the Effect devnet handle", () => {
    expect<DevnetHandle<Local>["manifest"]>().type.toBe<Promised<Devnet.Handle<Local>["manifest"]>>()
    expect<DevnetHandle<Local>["status"]>().type.toBe<Promised<Devnet.Handle<Local>["status"]>>()
  })

  it("has the declared chains only, at the top level and in chains", () => {
    expect(devnet.op).type.toBe(devnet.chains.op)
    expect(devnet).type.not.toHaveProperty("app")
    expect(devnet.restart).type.toBeCallableWith({ chain: "op" })
    expect(devnet.restart).type.not.toBeCallableWith({ chain: "nope" })
  })

  it("chains share the Effect handle's client type, and mirror its members", () => {
    expect<DevnetHandle<Local>["op"]["client"]>().type.toBe<EffectChain<Local, "op">["client"]>()
    expect<Parity<EffectChain<Local, "op">, PromiseChain<Local, "op">>>().type.toBe<true>()
    expect<Parity<EffectChain<Local, "l1">, PromiseChain<Local, "l1">>>().type.toBe<true>()
  })

  it("a module's Promise fields are on its chains only", () => {
    expect(devnet.op.sidecar.snapshots()).type.toBe<Promise<number>>()
    expect(devnet.l1).type.not.toHaveProperty("sidecar")
  })
})

describe("createDevnet", () => {
  class Indexer extends Context.Service<Indexer, { readonly url: string }>()("test/Indexer") {}
  const needsIndexer = Module.define()({
    name: "indexer",
    start: () => Effect.map(Indexer, (indexer) => ({ chain: () => ({ indexerUrl: indexer.url }) }))
  })

  it("accepts a devnet whose modules need only what it provides", () => {
    expect(createDevnet(local)).type.toBe<Promise<DevnetHandle<Local>>>()
  })

  it("rejects a devnet whose modules need other services", () => {
    const custom = defineDevnet({ chains: { l1: ethereum() }, modules: [needsIndexer({ chains: ["l1"] })] })

    expect(createDevnet).type.not.toBeCallableWith(custom)
  })
})
