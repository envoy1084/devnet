import { assert, describe, it } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as DevnetError from "devnet/effect/DevnetError"
import { canonicalJson } from "devnet/effect/internal/fingerprint"
import { define as defineProcessModule } from "devnet/effect/internal/moduleTypes"
import * as SetupModule from "devnet/effect/SetupModule"
import * as Source from "devnet/effect/Source"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"

const sidecar = defineProcessModule()({ name: "sidecar" })
const needsAa = defineProcessModule()({ name: "bundler", requires: ["aa"] })
const tokens = SetupModule.define()({
  name: "tokens",
  identifier: "test/tokens",
  version: "1",
  setup: () => Effect.succeed({})
})
const vault = SetupModule.define()({
  name: "vault",
  identifier: "test/vault",
  version: "1",
  dependsOn: [tokens.ref],
  setup: () => Effect.succeed({})
})

// Declarations built at run time, so the runtime checks run where the type checks cannot.
const dynamic = (chains: Record<string, unknown>) => Devnet.make("local").add(chains as never)
const throwsDeclaration = (build: () => unknown, message: string) =>
  assert.throws(build, Devnet.DeclarationError, message)

describe("Devnet", () => {
  describe("define", () => {
    it("gives the same declaration as the builder", () => {
      const record = Devnet.define({
        id: "local",
        chains: { l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) },
        modules: [sidecar({ chains: ["op"] })]
      })
      const builder = Devnet.make("local")
        .add({ l1: Chain.ethereum() })
        .add({ op: Chain.opStack({ parent: "l1" }) })
        .enable(sidecar({ chains: ["op"] }))

      assert.strictEqual(Devnet.fingerprint(record), Devnet.fingerprint(builder))
      assert.deepStrictEqual(Object.keys(record.chains), ["l1", "op"])
      assert.deepStrictEqual(record.toJSON(), {
        _id: "Devnet",
        identifier: "local",
        chains: ["l1", "op"],
        modules: ["sidecar"]
      })
    })

    it("defaults the identifier to devnet", () => {
      assert.strictEqual(Devnet.define({ chains: { l1: Chain.ethereum() } }).identifier, "devnet")
    })
  })

  describe("chain rules", () => {
    it("rejects names that are not identifiers", () => {
      throwsDeclaration(() => dynamic({ "a-b": Chain.ethereum() }), `devnet: chain name "a-b" must start with a letter`)
      throwsDeclaration(() => dynamic({ "1x": Chain.ethereum() }), `devnet: chain name "1x" must start with a letter`)
    })

    it("rejects reserved names with the type error's text", () => {
      throwsDeclaration(
        // oxlint-disable-next-line unicorn/no-thenable -- the test checks that this name is refused
        () => dynamic({ then: Chain.ethereum() }),
        `devnet: chain name "then" is reserved by the devnet handle; rename the chain`
      )
      throwsDeclaration(() => dynamic({ snapshot: Chain.ethereum() }), `devnet: chain name "snapshot" is reserved`)
    })

    it("rejects a chain declared twice and a value that is not a declaration", () => {
      throwsDeclaration(
        () => dynamic({ l1: Chain.ethereum() }).add({ l1: Chain.ethereum() } as never),
        `devnet: chain "l1" is already declared`
      )
      throwsDeclaration(() => dynamic({ l1: { family: "ethereum" } }), `devnet: chain "l1" is not a chain declaration`)
    })

    it("rejects undeclared and non-Ethereum parents", () => {
      throwsDeclaration(
        () => dynamic({ op: Chain.opStack({ parent: "l1" }) }),
        `devnet: chain "op" has parent "l1", which is not declared`
      )
      throwsDeclaration(
        () => dynamic({ t: Chain.tempo(), op: Chain.opStack({ parent: "t" }) }),
        `devnet: chain "op" (opStack) needs an ethereum-family parent; "t" is tempo`
      )
    })

    it("rejects two chains with the same explicit chain id", () => {
      throwsDeclaration(
        () => dynamic({ a: Chain.ethereum({ chainId: 7 }), b: Chain.monad({ chainId: 7 }) }),
        `devnet: chains "a" and "b" both use chain id 7`
      )
    })
  })

  describe("module rules", () => {
    const local = Devnet.make("local").add({ l1: Chain.ethereum(), t: Chain.tempo() })

    it("rejects reserved and duplicate module names", () => {
      const named = (name: string) => defineProcessModule()({ name })({ chains: ["l1"] })
      throwsDeclaration(
        () => local.enable(named("client") as never),
        `devnet: module name "client" collides with a chain handle member`
      )
      throwsDeclaration(
        () => local.enable(sidecar({ chains: ["l1"] })).enable(sidecar({ chains: ["t"] }) as never),
        `devnet: module name "sidecar" is used twice`
      )
    })

    it("rejects undeclared chains, missing dependencies and missing capabilities", () => {
      throwsDeclaration(
        () => local.enable(sidecar({ chains: ["op"] }) as never),
        `devnet: module "sidecar" lists chain "op", which is not declared in chains`
      )
      throwsDeclaration(
        () => local.enable(vault({ chains: ["l1"] }) as never),
        `devnet: module "vault" depends on "tokens", which is not enabled on chain "l1"`
      )
      throwsDeclaration(
        () => local.enable(needsAa({ chains: ["t"] }) as never),
        `devnet: module "bundler" needs capability "aa", which chain "t" (tempo) does not have`
      )
    })

    it("accepts a dependency enabled in the same call", () => {
      const enabled = local.enable(tokens({ chains: ["l1"] }), vault({ chains: ["l1"] }))
      assert.deepStrictEqual(enabled.modules.map((module) => module.name), ["tokens", "vault"])
    })
  })

  describe("withChainIds", () => {
    const ids = (declaration: Devnet.Devnet.Any) =>
      (JSON.parse(canonicalJson(declaration)) as { chains: Array<{ chainId: number }> }).chains.map((c) => c.chainId)
    const local = Devnet.define({
      id: "local",
      chains: { l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) },
      modules: [sidecar({ chains: ["op"] })]
    })

    it("changes the named chains' ids and keeps the chains and modules", () => {
      const derived = Devnet.withChainIds(local, { l1: 1 })

      // The op chain keeps the id it resolved to, though its family's default (31337) is free now.
      assert.deepStrictEqual(ids(local), [31337, 31338])
      assert.deepStrictEqual(ids(derived), [1, 31338])
      assert.deepStrictEqual(derived.toJSON(), {
        _id: "Devnet",
        identifier: "local@l1-1",
        chains: ["l1", "op"],
        modules: ["sidecar"]
      })
      assert.strictEqual(derived.modules[0], local.modules[0])
      assert.strictEqual(Devnet.fingerprint(local.pipe(Devnet.withChainIds({ l1: 1 }))), Devnet.fingerprint(derived))
    })

    it("gives the derived declaration its own identity", () => {
      const derived = Devnet.withChainIds(local, { l1: 1, op: 10 }, { id: "mainnet" })

      assert.strictEqual(derived.identifier, "mainnet")
      assert.strictEqual(Devnet.withChainIds(local, { l1: 1, op: 10 }).identifier, "local@l1-1,op-10")
      assert.notStrictEqual(Devnet.fingerprint(derived), Devnet.fingerprint(local))
      assert.notStrictEqual(Devnet.tag(derived).key, Devnet.tag(local).key)
    })

    it("keeps the options, and replaces the cache when given one", () => {
      const cached = Devnet.define({ chains: { l1: Chain.ethereum() }, cache: { kind: "accounts" } })

      assert.deepStrictEqual(Devnet.withChainIds(cached, { l1: 1 }).options.cache, { kind: "accounts" })
      assert.deepStrictEqual(Devnet.withChainIds(cached, { l1: 1 }, { cache: { kind: "full" } }).options.cache, {
        kind: "full"
      })
    })

    it("rejects an undeclared chain and a chain id another chain uses", () => {
      const pinned = Devnet.define({
        chains: { l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1", chainId: 10 }) }
      })

      throwsDeclaration(
        () => Devnet.withChainIds(local, { l3: 1 } as never),
        `devnet: withChainIds names chain "l3", which is not declared`
      )
      throwsDeclaration(
        () => Devnet.withChainIds(pinned, { l1: 10 }),
        `devnet: chains "l1" and "op" both use chain id 10`
      )
    })
  })

  describe("fingerprint", () => {
    const fresh = () => Devnet.define({ chains: { l1: Chain.ethereum(), l2: Chain.ethereum() } })

    it("is stable, and changes with the declaration", () => {
      const hardfork = Devnet.define({ chains: { l1: Chain.ethereum({ hardfork: "cancun" }), l2: Chain.ethereum() } })

      assert.match(Devnet.fingerprint(fresh()), /^[0-9a-f]{64}$/)
      assert.strictEqual(Devnet.fingerprint(fresh()), Devnet.fingerprint(fresh()))
      assert.notStrictEqual(Devnet.fingerprint(fresh()), Devnet.fingerprint(hardfork))
    })

    it("gives fresh chains distinct ids, explicit ids first", () => {
      const ids = (declaration: Devnet.Devnet.Any) =>
        (JSON.parse(canonicalJson(declaration)) as { chains: Array<{ chainId: number }> }).chains.map((c) => c.chainId)

      assert.deepStrictEqual(ids(fresh()), [31337, 31338])
      assert.deepStrictEqual(
        ids(Devnet.define({ chains: { l1: Chain.ethereum(), l2: Chain.ethereum({ chainId: 31337 }) } })),
        [31338, 31337]
      )
    })

    it("never contains fork URLs, headers or redacted values", () => {
      const declaration = Devnet.define({
        chains: {
          main: Chain.ethereum({
            source: Source.fork({
              url: "https://eth.example.com/v2/KEY0123456789",
              headers: { authorization: "Bearer TOKEN0123456789" },
              blockNumber: BigInt(100)
            }),
            anvil: { fork: { url: Redacted.make("https://other.example.com/SECRET0123456789") } } as never
          })
        }
      })
      const json = canonicalJson(declaration)

      assert.notMatch(json, /KEY0123456789|TOKEN0123456789|SECRET0123456789|\/v2\//)
      assert.include(json, `"blockNumber":"100"`)
    })
  })

  describe("chain", () => {
    class Mainnet extends Devnet.make("ens-mainnet").add({ l1: Chain.ethereum() }) {}

    // What a test runs without the layer: its requirement is erased, as by a loosely typed harness.
    const unprovided = <A>(service: Effect.Effect<A, never, unknown>) =>
      Effect.flip(Effect.catchDefect(service as Effect.Effect<A>, (defect) => Effect.fail(defect)))

    it.effect("without its layer, dies with a DevnetError naming the declaration and the layer to provide", () =>
      Effect.gen(function*() {
        const error = yield* unprovided(Devnet.chain(Mainnet, "l1"))
        const devnet = yield* unprovided(Devnet.tag(Mainnet))

        assert.isTrue(DevnetError.isDevnetError(error))
        assert.strictEqual((error as DevnetError.DevnetError).reason._tag, "NotProvided")
        assert.strictEqual(
          (error as DevnetError.DevnetError).message,
          `Devnet.chain(Mainnet, "l1") of devnet "ens-mainnet" is not provided: provide Devnet.layer(Mainnet), or run the test in DevnetTest.layer(Mainnet)`
        )
        assert.include((devnet as DevnetError.DevnetError).message, "Devnet.tag(Mainnet) of devnet")
      }))
  })
})
