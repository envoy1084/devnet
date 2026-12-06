import { assert, describe, it } from "@effect/vitest"
import * as Anvil from "devnet/effect/Anvil"
import * as Backend from "devnet/effect/Backend"
import * as Family from "devnet/effect/Family"
import { verifyNodeInfo } from "devnet/effect/internal/anvilNode"
import * as Source from "devnet/effect/Source"
import * as Units from "devnet/effect/Units"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as net from "node:net"

import { installedAnvil, isAlive, liveServices } from "../processes.test-utils.ts"

const services = Layer.provideMerge(Backend.layerProcess, liveServices)

const rpc = (url: string, method: string, params: ReadonlyArray<unknown> = []) =>
  Effect.promise(() =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
    }).then((response) => response.json() as Promise<{ readonly result: unknown }>)
  ).pipe(Effect.map((response) => response.result))

// A config for a chain in a fresh temporary directory.
const chain = Effect.fnUntraced(function*(overrides: Partial<Anvil.Config> = {}) {
  const fs = yield* FileSystem.FileSystem
  const directory = yield* fs.makeTempDirectoryScoped()
  const config: Anvil.Config = {
    chain: "l1",
    family: Family.ethereum,
    hardfork: "mainnet",
    chainId: 31337,
    source: Source.empty(),
    options: {},
    timestampInterval: 12,
    directory: `${directory}/l1`,
    ...overrides
  }
  return config
})

const closedPort = Effect.callback<number>((resume) => {
  const server = net.createServer()
  server.listen({ host: "127.0.0.1", port: 0 }, () => {
    const { port } = server.address() as net.AddressInfo
    server.close(() => resume(Effect.succeed(port)))
  })
})

describe("Anvil", () => {
  it.live("probe reads the version, flags and networks of the real binary", () =>
    Effect.gen(function*() {
      const capabilities = yield* Anvil.probe(yield* installedAnvil)

      assert.strictEqual(capabilities.version, "1.10.1")
      assert.isTrue(capabilities.tested)
      assert.deepStrictEqual([...capabilities.networks].sort(), ["base", "ethereum", "monad", "optimism", "tempo"])
      assert.isTrue(capabilities.celo)
      assert.isTrue(capabilities.flags.has("--fork-url"))
      assert.isTrue(capabilities.flags.has("--chain"))
    }).pipe(Effect.provide(services)))

  it.live("start answers on the discovered port and reports what it runs", () =>
    Effect.gen(function*() {
      const anvil = yield* Anvil.start(yield* chain())

      assert.strictEqual(yield* rpc(anvil.rpcUrl, "eth_chainId"), "0x7a69")
      assert.strictEqual(anvil.chainId, 31337)
      assert.strictEqual(anvil.nodeInfo.hardFork, "Bpo2")
      assert.strictEqual(anvil.nodeInfo.network, "ethereum")
      assert.strictEqual(anvil.nodeInfo.baseFee, BigInt(0))
      assert.strictEqual(anvil.hardfork.flag, "ethereum:bpo2")
      assert.include(anvil.argv, "ethereum:bpo2")
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("accounts come from the accounts file, also with a random mnemonic", () =>
    Effect.gen(function*() {
      const anvil = yield* Anvil.start(
        yield* chain({ options: { accounts: { count: 3, mnemonic: { random: true } } } })
      )

      const listed = (yield* rpc(anvil.rpcUrl, "eth_accounts")) as ReadonlyArray<string>
      assert.strictEqual(anvil.accounts.length, 3)
      assert.deepStrictEqual(
        anvil.accounts.map((account) => account.address.toLowerCase()),
        listed.map((a) => a.toLowerCase())
      )
      assert.notInclude(JSON.stringify(anvil), String(anvil.accounts[0]!.privateKey))
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("the block timestamp interval is set after the start", () =>
    Effect.gen(function*() {
      const anvil = yield* Anvil.start(yield* chain({ family: Family.opStack, timestampInterval: 2 }))

      yield* rpc(anvil.rpcUrl, "anvil_mine", ["0x2"])
      const block = (yield* rpc(anvil.rpcUrl, "eth_getBlockByNumber", ["latest", false])) as {
        readonly timestamp: string
      }

      assert.strictEqual(BigInt(block.timestamp), Anvil.defaults.genesisTimestamp + BigInt(4))
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("nodeInfo verification accepts the real node and names a mismatch", () =>
    Effect.gen(function*() {
      const anvil = yield* Anvil.start(yield* chain({ family: Family.opStack, chainId: 901, hardfork: "karst" }))
      const expected = { hardfork: anvil.hardfork, network: "optimism" as const, chainId: 901 }

      const reasonOf = (
        result: Result.Result<void, { readonly reason: { readonly _tag: string; readonly message: string } }>
      ) => Result.isFailure(result) ? result.failure.reason.message : "ok"

      assert.strictEqual(reasonOf(verifyNodeInfo("op", expected, anvil.nodeInfo)), "ok")
      assert.include(
        reasonOf(
          verifyNodeInfo("op", { ...expected, hardfork: { ...anvil.hardfork, name: "jovian" } }, anvil.nodeInfo)
        ),
        "reports hardfork Karst, expected jovian"
      )
      assert.include(
        reasonOf(verifyNodeInfo("op", { ...expected, network: "base" }, anvil.nodeInfo)),
        "network optimism"
      )
      assert.include(reasonOf(verifyNodeInfo("op", { ...expected, chainId: 10 }, anvil.nodeInfo)), "chain id 901")
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("an unreachable fork fails with ForkUnavailable naming only the host", () =>
    Effect.gen(function*() {
      const port = yield* closedPort
      const config = yield* chain({
        chainId: undefined,
        source: Source.fork({
          url: `http://user:secret@127.0.0.1:${port}/v2/KEY0123456789`,
          retries: 0,
          timeout: Units.Millis(500)
        })
      })

      const error = yield* Effect.flip(Anvil.start(config))

      assert.strictEqual(error.reason._tag, "ForkUnavailable")
      assert.include(error.message, `127.0.0.1:${port}`)
      for (const secret of ["secret", "KEY0123456789", "user"]) assert.notInclude(error.message, secret)
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("closing the scope stops anvil and frees its port", () =>
    Effect.gen(function*() {
      const config = yield* chain()

      const anvil = yield* Effect.scoped(Anvil.start(config))

      assert.isFalse(isAlive(anvil.node.pid!))
      const refused = yield* Effect.promise(() => fetch(anvil.rpcUrl).then(() => false, () => true))
      assert.isTrue(refused)
    }).pipe(Effect.scoped, Effect.provide(services)))
})
