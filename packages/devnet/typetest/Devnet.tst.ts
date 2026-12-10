import * as Chain from "devnet/effect/Chain"
import * as ChainClock from "devnet/effect/ChainClock"
import * as Devnet from "devnet/effect/Devnet"
import type * as DevnetError from "devnet/effect/DevnetError"
import * as Family from "devnet/effect/Family"
import type { ChainServiceId } from "devnet/effect/internal/surface"
import type * as Sidecar from "devnet/effect/Sidecar"
import * as Effect from "effect/Effect"
import type * as Layer from "effect/Layer"
import { describe, expect, it } from "tstyche"
import type { Client } from "viem"

import { sidecar } from "../test/fixtures/sidecarModule.fixture.ts"

const labelActions = (client: Client) => ({ label: () => client.uid })

class Local extends Devnet.make("local").add({ l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) }) {}

describe("Devnet", () => {
  it("names the identifier and chains of a declaration", () => {
    expect<Devnet.Devnet.Identifier<typeof Local>>().type.toBe<"local">()
    expect<Devnet.Devnet.ChainName<typeof Local>>().type.toBe<"l1" | "op">()
    expect(Local).type.toBeAssignableTo<Devnet.Devnet.Any>()
  })

  it("rejects the handle members added by the runtime as chain names", () => {
    expect(Devnet.define).type.not.toBeCallableWith({ chains: { status: Chain.ethereum() } })
    expect(Devnet.define).type.not.toBeCallableWith({ chains: { restart: Chain.ethereum() } })
    expect(Devnet.define).type.not.toBeCallableWith({ chains: { isolation: Chain.ethereum() } })
  })
})

describe("Chain", () => {
  it("a preset keeps its family and chain id in the type", () => {
    const unichain = Chain.preset(Family.presets.unichain, { parent: "l1" })

    expect(unichain).type.toBeAssignableTo<Chain.Declaration<"opStack", number, "l1">>()
    expect(Chain.ethereum({ chainId: 7 })).type.toBe<Chain.Declaration<"ethereum", 7, undefined>>()
  })
})

describe("Devnet.layer and keyed services", () => {
  class Mods extends Devnet.make("mods")
    .add({ l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) })
    .enable(sidecar({ chains: ["op"] }))
  {}

  it("a chain service leaves its key in the requirements", () => {
    const program = Effect.flatMap(Devnet.chain(Local, "op"), (op) => op.use((client) => client.getChainId()))

    expect(program).type.toBe<
      Effect.Effect<number, DevnetError.DevnetError, ChainServiceId<"local", "op">>
    >()
    expect(Devnet.chain).type.not.toBeCallableWith(Local, "nope")
  })

  it("a module's fields are on its chains only", () => {
    const op = Effect.map(Devnet.chain(Mods, "op"), (chain) => chain.sidecar.url)
    const l1 = Effect.map(Devnet.chain(Mods, "l1"), (chain) => chain)

    expect(op).type.toBe<Effect.Effect<string, never, ChainServiceId<"mods", "op">>>()
    expect<Effect.Success<typeof l1>>().type.not.toHaveProperty("sidecar")
  })

  it("a chain service over a union of names requires each chain's service and has one client", () => {
    const name = "l1" as "l1" | "op"
    const program = Effect.map(Devnet.chain(Mods, name), (chain) => chain.client.extend(labelActions))

    expect<Effect.Services<typeof program>>().type.toBe<ChainServiceId<"mods", "l1"> | ChainServiceId<"mods", "op">>()
    expect<Effect.Success<typeof program>["label"]>().type.toBe<() => string>()
    expect<Layer.Services<ReturnType<typeof Chain.layerCurrent<typeof Mods, "l1" | "op">>>>().type.toBe<
      ChainServiceId<"mods", "l1"> | ChainServiceId<"mods", "op">
    >()
    const simulated = ChainClock.simulateAt(Mods, name, { at: 0n, calls: [] })
    expect<Effect.Services<typeof simulated>>().type.toBe<ChainServiceId<"mods", "l1"> | ChainServiceId<"mods", "op">>()
  })

  it("the layer provides every chain and requires what its modules need", () => {
    const live = Devnet.layer(Mods)

    expect<Layer.Success<typeof live>>().type.toBe<Devnet.Services<typeof Mods>>()
    expect<ChainServiceId<"mods", "l1">>().type.toBeAssignableTo<Layer.Success<typeof live>>()
    expect<Sidecar.Sidecar>().type.toBeAssignableTo<Layer.Services<typeof live>>()
  })

  it("the devnet handle has the chains at the top level", () => {
    const handle = Effect.map(Devnet.tag(Mods), (devnet) => devnet.op)

    expect<Effect.Success<typeof handle>>().type.toBe<Devnet.Handle<typeof Mods>["chains"]["op"]>()
  })
})
