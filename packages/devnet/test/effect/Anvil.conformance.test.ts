import { assert, describe, it } from "@effect/vitest"
import * as Anvil from "devnet/effect/Anvil"
import * as Backend from "devnet/effect/Backend"
import * as Family from "devnet/effect/Family"
import * as Hardfork from "devnet/effect/Hardfork"
import * as Source from "devnet/effect/Source"
import * as Units from "devnet/effect/Units"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Redacted from "effect/Redacted"
import * as http from "node:http"
import * as net from "node:net"
import * as zlib from "node:zlib"

import { liveServices } from "../processes.test-utils.ts"

const services = Layer.provideMerge(Backend.layerProcess, liveServices)
const table = Hardfork.tables.at(-1)!
const donor = "0x00000000000000000000000000000000000d0d0d"

const rpc = (url: string, method: string, params: ReadonlyArray<unknown> = []) =>
  Effect.promise(() =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
    }).then((response) => response.json() as Promise<{ readonly result: unknown }>)
  ).pipe(Effect.map((response) => response.result))

const chain = Effect.fnUntraced(function*(name: string, overrides: Partial<Anvil.Config> = {}) {
  const fs = yield* FileSystem.FileSystem
  const directory = yield* fs.makeTempDirectoryScoped()
  const config: Anvil.Config = {
    chain: name,
    family: Family.ethereum,
    hardfork: "mainnet",
    chainId: 31337,
    source: Source.empty(),
    options: {},
    timestampInterval: 12,
    directory: `${directory}/${name}`,
    ...overrides
  }
  return config
})

const start = (name: string, overrides: Partial<Anvil.Config> = {}) =>
  Effect.flatMap(chain(name, overrides), (config) => Anvil.start(config))

// An upstream chain to fork from: a few blocks and one transaction to fork after.
const upstream = Effect.gen(function*() {
  const anvil = yield* start("upstream", { chainId: 4242 })
  const from = anvil.accounts[0]!.address
  yield* rpc(anvil.rpcUrl, "anvil_setBalance", [donor, "0xde0b6b3a7640000"])
  const hash = (yield* rpc(anvil.rpcUrl, "eth_sendTransaction", [{ from, to: donor, value: "0x1" }])) as `0x${string}`
  yield* rpc(anvil.rpcUrl, "anvil_mine", ["0x3"])
  return { anvil, hash }
})

const balance = (url: string, block = "latest") =>
  Effect.map(rpc(url, "eth_getBalance", [donor, block]), (result) => BigInt(result as string))

const closedPort = Effect.callback<number>((resume) => {
  const server = net.createServer()
  server.listen({ host: "127.0.0.1", port: 0 }, () => {
    const { port } = server.address() as net.AddressInfo
    server.close(() => resume(Effect.succeed(port)))
  })
})

// A proxy to `target` that records the headers of every request, until the scope closes.
const recordingProxy = (target: string) =>
  Effect.acquireRelease(
    Effect.callback<
      { readonly url: string; readonly headers: Array<http.IncomingHttpHeaders>; readonly server: http.Server }
    >(
      (resume) => {
        const headers: Array<http.IncomingHttpHeaders> = []
        const server = http.createServer((request, response) => {
          headers.push(request.headers)
          let body = ""
          request.on("data", (chunk) => (body += chunk))
          request.on("end", () => {
            fetch(target, { method: "POST", headers: { "content-type": "application/json" }, body })
              .then((upstream) => upstream.text())
              .then((text) => response.end(text), () => response.end())
          })
        })
        server.listen({ host: "127.0.0.1", port: 0 }, () => {
          const { port } = server.address() as net.AddressInfo
          resume(Effect.succeed({ url: `http://127.0.0.1:${port}`, headers, server }))
        })
      }
    ),
    ({ server }) => Effect.callback<void>((resume) => void server.close(() => resume(Effect.void)))
  )

const families: ReadonlyArray<readonly [Family.Family.Any, string, string]> = [
  [Family.ethereum, "ethereum", "Bpo2"],
  [Family.opStack, "optimism", "Karst"],
  [Family.base, "base", "Denim"],
  [Family.tempo, "tempo", "T13"],
  [Family.monad, "monad", "MonadTen"],
  [Family.celo, "celo", "Bpo2"]
]

describe("Anvil conformance", () => {
  describe("families", () => {
    for (const [family, network, hardFork] of families) {
      it.live(`${family.name} starts on mainnet's hardfork`, () =>
        Effect.gen(function*() {
          const anvil = yield* start(family.name, { family, chainId: 31338 })

          assert.strictEqual(anvil.nodeInfo.network, network)
          assert.strictEqual(anvil.nodeInfo.hardFork.toLowerCase(), hardFork.toLowerCase())
          assert.strictEqual(anvil.nodeInfo.chainId, 31338)
        }).pipe(Effect.scoped, Effect.provide(services)))
    }
  })

  describe("hardforks", () => {
    const familyOf: Readonly<Record<Hardfork.Namespace, Family.Family.Any>> = {
      ethereum: Family.ethereum,
      optimism: Family.opStack,
      base: Family.base,
      tempo: Family.tempo,
      monad: Family.monad
    }
    for (const namespace of Object.keys(familyOf) as ReadonlyArray<Hardfork.Namespace>) {
      for (const name of Hardfork.names(namespace, table)) {
        it.live(`${namespace}:${name} starts and anvil reports it`, () =>
          Effect.gen(function*() {
            const anvil = yield* start(namespace, { family: familyOf[namespace], hardfork: name })

            assert.strictEqual(anvil.nodeInfo.hardFork.toLowerCase(), name.toLowerCase())
          }).pipe(Effect.scoped, Effect.provide(services)))
      }
    }
  })

  describe("sources", () => {
    it.live("empty pins the genesis timestamp and number", () =>
      Effect.gen(function*() {
        const anvil = yield* start("l1", {
          source: Source.empty({ timestamp: BigInt(1_800_000_000), number: BigInt(7) })
        })

        const block = (yield* rpc(anvil.rpcUrl, "eth_getBlockByNumber", ["latest", false])) as {
          readonly number: string
          readonly timestamp: string
        }
        assert.strictEqual(BigInt(block.number), BigInt(7))
        assert.strictEqual(BigInt(block.timestamp), BigInt(1_800_000_000))
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("genesis from an object sets balances and the block gas limit", () =>
      Effect.gen(function*() {
        const genesis = {
          config: { chainId: 31337 },
          gasLimit: "0x2faf080",
          timestamp: "0x0",
          alloc: { [donor]: { balance: "0x2a" } }
        }

        const anvil = yield* start("l1", { source: Source.genesis({ json: genesis }) })

        const genesisBlock = (yield* rpc(anvil.rpcUrl, "eth_getBlockByNumber", ["0x0", false])) as {
          readonly gasLimit: string
        }
        assert.strictEqual(yield* balance(anvil.rpcUrl), BigInt(42))
        assert.strictEqual(BigInt(genesisBlock.gasLimit), BigInt(50_000_000))
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("state loads a dump, plain or gzipped", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const directory = yield* fs.makeTempDirectoryScoped()
        const source = yield* start("dumped")
        yield* rpc(source.rpcUrl, "anvil_setBalance", [donor, "0x539"])
        const dump = Buffer.from(((yield* rpc(source.rpcUrl, "anvil_dumpState")) as string).slice(2), "hex")
        yield* fs.writeFile(path.join(directory, "state.json.gz"), dump)
        yield* fs.writeFile(path.join(directory, "state.json"), zlib.gunzipSync(dump))

        const plain = yield* start("plain", { source: Source.state(path.join(directory, "state.json")) })
        const gzipped = yield* start("gzipped", { source: Source.state(path.join(directory, "state.json.gz")) })

        assert.strictEqual(yield* balance(plain.rpcUrl), BigInt(1337))
        assert.strictEqual(yield* balance(gzipped.rpcUrl), BigInt(1337))
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("fork at a pinned block keeps the upstream chain id", () =>
      Effect.gen(function*() {
        const { anvil: up } = yield* upstream

        const fork = yield* start("fork", {
          chainId: undefined,
          source: Source.fork({ url: up.rpcUrl, blockNumber: BigInt(1) })
        })

        assert.strictEqual(fork.chainId, 4242)
        assert.strictEqual(fork.nodeInfo.forkBlockNumber, BigInt(1))
        assert.strictEqual(yield* balance(fork.rpcUrl), BigInt("0xde0b6b3a7640001"))
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("fork counts a negative block back from the latest", () =>
      Effect.gen(function*() {
        // Only mined blocks upstream: a transaction still in the coalescing window would move the latest block.
        const up = yield* start("upstream", { chainId: 4242 })
        yield* rpc(up.rpcUrl, "anvil_mine", ["0x4"])

        const fork = yield* start("fork", {
          chainId: undefined,
          source: Source.fork({ url: up.rpcUrl, blockNumber: BigInt(-2) })
        })

        assert.strictEqual(fork.nodeInfo.forkBlockNumber, BigInt(2))
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("fork after a transaction includes it", () =>
      Effect.gen(function*() {
        const { anvil: up, hash } = yield* upstream

        const fork = yield* start("fork", {
          chainId: undefined,
          source: Source.fork({ url: up.rpcUrl, transactionHash: hash })
        })

        assert.strictEqual(yield* balance(fork.rpcUrl), BigInt("0xde0b6b3a7640001"))
      }).pipe(Effect.scoped, Effect.provide(services)))

    // anvil reads the chain id from the first URL only, so a dead first URL fails the start; several working URLs
    // are used round-robin.
    it.live("fork accepts several upstream URLs", () =>
      Effect.gen(function*() {
        const { anvil: up } = yield* upstream
        const proxy = yield* recordingProxy(up.rpcUrl)

        const fork = yield* start("fork", {
          chainId: undefined,
          source: Source.fork({ url: [up.rpcUrl, proxy.url], blockNumber: BigInt(1), noStorageCaching: true })
        })
        yield* balance(fork.rpcUrl, "0x1")

        assert.strictEqual(fork.chainId, 4242)
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("a dead first fork URL fails the start with ForkUnavailable", () =>
      Effect.gen(function*() {
        const { anvil: up } = yield* upstream
        const closed = yield* closedPort

        const error = yield* Effect.flip(start("fork", {
          chainId: undefined,
          source: Source.fork({ url: [`http://127.0.0.1:${closed}`, up.rpcUrl], blockNumber: BigInt(1), retries: 0 })
        }))

        assert.strictEqual(error.reason._tag, "ForkUnavailable")
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("fork sends its headers upstream", () =>
      Effect.gen(function*() {
        const { anvil: up } = yield* upstream
        const proxy = yield* recordingProxy(up.rpcUrl)

        yield* start("fork", {
          chainId: undefined,
          source: Source.fork({
            url: proxy.url,
            blockNumber: BigInt(1),
            headers: { "x-devnet-test": Redacted.make("secret-header-value") },
            noNodeInfo: true,
            noStorageCaching: true,
            stateByNumber: true
          })
        })

        assert.isTrue(proxy.headers.some((headers) => headers["x-devnet-test"] === "secret-header-value"))
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("fork with a state loads the dump on top of the fork", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const directory = yield* fs.makeTempDirectoryScoped()
        const { anvil: up } = yield* upstream
        const first = yield* start("first", {
          chainId: undefined,
          source: Source.fork({ url: up.rpcUrl, blockNumber: BigInt(1) })
        })
        yield* rpc(first.rpcUrl, "anvil_setBalance", [donor, "0x7"])
        const dump = Buffer.from(((yield* rpc(first.rpcUrl, "anvil_dumpState")) as string).slice(2), "hex")
        yield* fs.writeFile(path.join(directory, "state.json"), zlib.gunzipSync(dump))

        const fork = yield* start("second", {
          chainId: undefined,
          source: Source.fork({ url: up.rpcUrl, blockNumber: BigInt(1), state: path.join(directory, "state.json") })
        })

        assert.strictEqual(yield* balance(fork.rpcUrl), BigInt(7))
      }).pipe(Effect.scoped, Effect.provide(services)))
  })

  describe("every option starts real anvil", () => {
    const withDirectory = Effect.fnUntraced(function*(f: (directory: string) => Partial<Anvil.Config>) {
      const fs = yield* FileSystem.FileSystem
      return f(yield* fs.makeTempDirectoryScoped())
    })

    const options: ReadonlyArray<readonly [string, (directory: string) => Partial<Anvil.Config>]> = [
      ["server", (d) => ({
        options: {
          server: { cors: { allowOrigin: "https://app.test" }, ipc: `${d}/anvil.ipc`, cachePath: `${d}/cache` }
        }
      })],
      ["no cors and default ipc", () => ({ options: { server: { cors: "disabled" } } })],
      ["accounts", () => ({
        options: {
          accounts: {
            count: 3,
            balance: Units.Ether(BigInt(500)),
            mnemonic: { phrase: Redacted.make("test test test test test test test test test test test junk") },
            derivationPath: "m/44'/60'/0'/0/",
            fund: { [donor]: Units.Ether(BigInt(7)) },
            autoImpersonate: true
          }
        }
      })],
      ["seeded mnemonic", () => ({ options: { accounts: { mnemonic: { seed: BigInt(42) } } } })],
      ["chain", () => ({ options: { chain: { slotsInAnEpoch: 8 } } })],
      ["interval mining", () => ({
        options: {
          mining: { mode: "interval", blockTime: Units.Seconds(1), mixed: true, order: "fifo", maxTransactions: 10 }
        }
      })],
      ["manual mining", () => ({ options: { mining: { mode: "manual" } } })],
      ["state", (d) => ({
        options: {
          state: {
            dump: `${d}/out.json`,
            interval: Units.Seconds(30),
            preserveHistorical: true,
            pruneHistory: 4,
            transactionBlockKeeper: 64
          }
        }
      })],
      ["state path", (d) => ({ options: { state: { path: `${d}/state.json`, maxPersistedStates: 8 } } })],
      ["evm", () => ({
        options: {
          evm: {
            gasLimit: BigInt(60_000_000),
            txGasLimit: true,
            gasPrice: Units.Wei(BigInt(1)),
            disableMinPriorityFee: true,
            codeSizeLimit: 100_000,
            memoryLimit: BigInt(100_000_000),
            stepsTracing: true,
            disableCreate2Deployer: true,
            disablePoolBalanceChecks: true
          }
        }
      })],
      ["evm limits disabled", () => ({ options: { evm: { gasLimit: "disabled", codeSizeLimit: "disabled" } } })],
      ["tempo", () => ({
        family: Family.tempo,
        options: {
          tempo: {
            feePayer: "0xa0Ee7A142d267C1f36714E4a8F75612F20a79720",
            epochLength: 100,
            consensusSeed: `0x${"ab".repeat(32)}`
          }
        }
      })],
      ["base", () => ({ family: Family.base, options: { base: { activationAdmin: donor } } })],
      ["logging", () => ({
        options: {
          server: { port: 0 },
          logging: { verbosity: 3, color: "always", printTraces: true, disableConsoleLog: true }
        }
      })]
    ]

    for (const [name, overrides] of options) {
      it.live(name, () =>
        Effect.gen(function*() {
          const anvil = yield* Effect.flatMap(withDirectory(overrides), (o) => start(name.replace(/\W+/g, "-"), o))

          assert.isString(yield* rpc(anvil.rpcUrl, "eth_chainId"))
        }).pipe(Effect.scoped, Effect.provide(services)))
    }

    it.live("fork options", () =>
      Effect.gen(function*() {
        const { anvil: up } = yield* upstream

        const fork = yield* start("fork", {
          chainId: undefined,
          source: Source.fork({
            url: up.rpcUrl,
            blockNumber: BigInt(1),
            chainId: 4242,
            timeout: Units.Millis(5000),
            retries: 1,
            retryBackoff: Units.Millis(50),
            rateLimit: 1000,
            noBal: true
          })
        })
        const unlimited = yield* start("fork-unlimited", {
          chainId: undefined,
          source: Source.fork({ url: up.rpcUrl, blockNumber: BigInt(1), rateLimit: "disabled" })
        })

        assert.strictEqual(fork.chainId, 4242)
        assert.strictEqual(unlimited.chainId, 4242)
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("fixed port with json logs", () =>
      Effect.gen(function*() {
        const port = yield* closedPort

        const anvil = yield* start("json", { options: { server: { port }, logging: { format: "json" } } })

        assert.strictEqual(anvil.port, port)
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("fixed port with quiet logs", () =>
      Effect.gen(function*() {
        const port = yield* closedPort

        const anvil = yield* start("quiet", { options: { server: { port }, logging: { quiet: true } } })

        assert.strictEqual(anvil.port, port)
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("markdown logs", () =>
      Effect.gen(function*() {
        const port = yield* closedPort

        const anvil = yield* start("markdown", { options: { server: { port }, logging: { format: "markdown" } } })

        assert.strictEqual(anvil.port, port)
      }).pipe(Effect.scoped, Effect.provide(services)))
  })
})
