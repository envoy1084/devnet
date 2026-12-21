import { assert, describe, layer } from "@effect/vitest"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Http from "node:http"
import {
  type Address,
  createClient,
  encodeFunctionData,
  getAddress,
  type Hex,
  http,
  keccak256,
  numberToHex,
  parseEther,
  toHex
} from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { foundry } from "viem/chains"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import type * as DevnetError from "devnet/effect/DevnetError"
import { use } from "devnet/effect/internal/chainUse"
import * as SetupModule from "devnet/effect/SetupModule"
import { capture, runCapture, type Sample } from "devnet/modules/capture"
import * as Redacted from "effect/Redacted"
import { deployContract, getBalance, readContract, waitForTransactionReceipt } from "viem/actions"

import { anvilServices, startAnvil } from "../anvil.test-utils.ts"
import { offchainEchoAbi, offchainEchoBytecode } from "../fixtures/contracts/offchainEcho.ts"
import { tokenAbi, tokenBytecode } from "../fixtures/contracts/token.ts"
import { vaultAbi, vaultBytecode } from "../fixtures/contracts/vault.ts"
import { processesMentioning } from "../promise/promise.test-utils.ts"

const holder: Address = "0x00000000000000000000000000000000000a11ce"

/**
 * The chain captures read from: a local anvil with a token, a vault holding some of it, a funded holder, and a
 * CCIP-Read contract whose gateway answers with the query's hash and counts its requests.
 */
interface SourceService {
  readonly url: string
  readonly blockNumber: bigint
  /** The pinned block's timestamp, in seconds. */
  readonly timestamp: bigint
  readonly token: Address
  readonly vault: Address
  readonly echo: Address
  /** The gateway URL the echo contract names. */
  readonly gatewayUrl: string
  readonly gatewayRequests: () => number
}

const gatewayAnswer = (query: Hex) => keccak256(query)

// A CCIP-Read gateway on 127.0.0.1 for the current scope: GET /{sender}/{data} answers `{ data: keccak256(data) }`.
const startGateway = Effect.acquireRelease(
  Effect.callback<{ readonly server: Http.Server; readonly url: string; readonly requests: () => number }>(
    (resume) => {
      let requests = 0
      const server = Http.createServer((request, response) => {
        requests++
        const data = request.url!.split("/").at(-1) as Hex
        response.setHeader("content-type", "application/json")
        response.end(JSON.stringify({ data: gatewayAnswer(data) }))
      })
      server.listen(0, "127.0.0.1", () => {
        const { port } = server.address() as { readonly port: number }
        resume(Effect.succeed({ server, url: `http://127.0.0.1:${port}/{sender}/{data}`, requests: () => requests }))
      })
    }
  ),
  ({ server }) => Effect.callback<void>((resume) => void server.close(() => resume(Effect.void)))
)
class SourceChain extends Context.Service<SourceChain, SourceService>()("test/SourceChain") {
  static readonly layer = Layer.effect(
    SourceChain,
    Effect.gen(function*() {
      const gateway = yield* startGateway
      const anvil = yield* startAnvil({ chainId: 4242 })
      const account = privateKeyToAccount(Redacted.value(anvil.accounts[0]!.privateKey))
      const client = createClient({
        chain: { ...foundry, id: 4242 },
        transport: http(anvil.rpcUrl),
        account,
        pollingInterval: 50
      })
      const deploy = (
        abi: typeof tokenAbi | typeof vaultAbi | typeof offchainEchoAbi,
        bytecode: `0x${string}`,
        args?: ReadonlyArray<unknown>
      ) =>
        use(client, async (scoped) => {
          const hash = await deployContract(scoped, { abi, bytecode, args } as never)
          return (await waitForTransactionReceipt(scoped, { hash })).contractAddress!
        })
      const token = yield* deploy(tokenAbi, tokenBytecode)
      const vault = yield* deploy(vaultAbi, vaultBytecode, [token, account.address])
      const echo = yield* deploy(offchainEchoAbi, offchainEchoBytecode, [gateway.url, BigInt(7)])
      const rpc = (method: string, params: ReadonlyArray<unknown>) =>
        use(
          client,
          (scoped) => scoped.request({ method: method as never, params: params as never }) as Promise<unknown>
        )
      yield* rpc("anvil_dealERC20", [holder, token, numberToHex(BigInt(1000))])
      yield* rpc("anvil_dealERC20", [vault, token, numberToHex(BigInt(250))])
      yield* rpc("anvil_setBalance", [holder, numberToHex(parseEther("3"))])
      yield* rpc("anvil_mine", ["0x1", "0x0"])
      const block = yield* use(
        client,
        (scoped) => scoped.request({ method: "eth_getBlockByNumber", params: ["latest", false] })
      )
      return {
        url: anvil.rpcUrl,
        blockNumber: BigInt(block!.number!),
        timestamp: BigInt(block!.timestamp),
        token,
        vault,
        echo,
        gatewayUrl: gateway.url,
        gatewayRequests: gateway.requests
      }
    })
  ).pipe(Layer.provide(anvilServices))
}

const samplesOf = (source: SourceService): ReadonlyArray<Sample> => [
  {
    label: "holder balance",
    to: source.token,
    data: encodeFunctionData({ abi: tokenAbi, functionName: "balanceOf", args: [holder] })
  },
  { label: "vault assets", to: source.vault, data: encodeFunctionData({ abi: vaultAbi, functionName: "totalAssets" }) }
]

const contractsOf = (source: SourceService) => ({
  token: { address: source.token, abi: tokenAbi },
  vault: { address: source.vault, abi: vaultAbi }
})

/** Starts `devnet` with the cache in `directory` and reads its l1 chain. */
const withL1 = <A>(
  devnet: Devnet.Devnet.Any,
  read: (l1: Chain.Handle & Record<string, any>) => Effect.Effect<A, DevnetError.DevnetError>,
  cache?: { readonly directory: string; readonly mode: SetupModule.CacheMode }
) =>
  Effect.scoped(Effect.gen(function*() {
    const context = yield* Layer.build(Devnet.layer(devnet) as unknown as Layer.Layer<never, DevnetError.DevnetError>)
    const l1 = yield* Effect.orDie(Effect.provideContext(Effect.service(Devnet.chain(devnet, "l1")), context as never))
    return yield* read(l1 as never)
  })).pipe(
    Effect.provideService(SetupModule.CacheMode, cache?.mode ?? "off"),
    Effect.provideService(SetupModule.CacheDirectory, cache?.directory),
    Effect.provide(anvilServices)
  )

describe("capture", () => {
  layer(SourceChain.layer, { timeout: "60 seconds", excludeTestServices: true })((it) => {
    it.effect("copies the contracts the samples read, and the copy answers the samples as the source does", () =>
      Effect.gen(function*() {
        const source = yield* SourceChain
        class Captured extends Devnet.make("captured").add({ l1: Chain.ethereum() }).enable(
          capture({
            chains: ["l1"],
            fork: { url: source.url, blockNumber: source.blockNumber },
            samples: samplesOf(source),
            contracts: contractsOf(source)
          })
        ) {}

        const result = yield* withL1(Captured, (l1) =>
          Effect.gen(function*() {
            const read = (address: Address, data: `0x${string}`) =>
              l1.use((client) => client.call({ to: address, data }).then((outcome) => outcome.data))
            return {
              data: { source: l1.capture.source, accounts: l1.capture.accounts > 0 },
              tokenCode: yield* l1.use((client) => client.getCode({ address: source.token })),
              holderBalance: yield* l1.use(() => l1.capture.token.read.balanceOf([holder])),
              vaultAssets: yield* l1.use(() => l1.contracts.vault.read.totalAssets()),
              holderEther: yield* l1.use((client) => getBalance(client, { address: holder })),
              unread: yield* read(source.token, encodeFunctionData({ abi: tokenAbi, functionName: "totalSupply" }))
            }
          }))

        assert.deepStrictEqual(result.data, {
          source: { chainId: 4242, blockNumber: source.blockNumber, timestamp: source.timestamp },
          accounts: true
        })
        assert.isDefined(result.tokenCode)
        assert.strictEqual(result.holderBalance, BigInt(1000))
        assert.strictEqual(result.vaultAssets, BigInt(250))
        // Balances are not copied by default, and slots no sample read stay empty.
        assert.strictEqual(result.holderEther, BigInt(0))
        assert.strictEqual(BigInt(result.unread!), BigInt(0))
      }))

    it.effect("names the sample a missing slot breaks", () =>
      Effect.gen(function*() {
        const source = yield* SourceChain
        const holderSlot = keccak256(`0x${holder.slice(2).padStart(64, "0")}${"0".repeat(64)}`)
        class Excluded extends Devnet.make("excluded").add({ l1: Chain.ethereum() }).enable(
          capture({
            chains: ["l1"],
            fork: { url: source.url, blockNumber: source.blockNumber },
            samples: samplesOf(source),
            exclude: [{ address: source.token, slots: [holderSlot] }]
          })
        ) {}

        const error = yield* Effect.flip(withL1(Excluded, () => Effect.void))
        const cause = (error.reason as { readonly cause: DevnetError.DevnetError }).cause

        assert.strictEqual(cause.reason._tag, "CaptureMismatch")
        assert.strictEqual((cause.reason as { readonly sample: string }).sample, "holder balance")
      }))

    it.effect("fails when a listed contract was not copied", () =>
      Effect.gen(function*() {
        const source = yield* SourceChain
        class Untouched extends Devnet.make("untouched").add({ l1: Chain.ethereum() }).enable(
          capture({
            chains: ["l1"],
            fork: { url: source.url, blockNumber: source.blockNumber },
            samples: samplesOf(source).slice(0, 1),
            contracts: { vault: { address: source.vault, abi: vaultAbi } }
          })
        ) {}

        const error = yield* Effect.flip(withL1(Untouched, () => Effect.void))
        const cause = (error.reason as { readonly cause: DevnetError.DevnetError }).cause

        assert.strictEqual(cause.reason._tag, "DeployFailed")
        assert.include(cause.message, "vault")
      }))

    it.effect("runs install after the copy, and stops the fork when setup ends", () =>
      Effect.gen(function*() {
        const source = yield* SourceChain
        class Installed extends Devnet.make("installed").add({ l1: Chain.ethereum() }).enable(
          capture({
            chains: ["l1"],
            fork: { url: source.url, blockNumber: source.blockNumber },
            samples: samplesOf(source),
            install: (ctx) =>
              Effect.asVoid(
                ctx.write(
                  { address: source.token, abi: tokenAbi } as never,
                  "transfer",
                  [holder, BigInt(0)],
                  { account: ctx.accounts.deployer }
                )
              )
          })
        ) {}

        const forks = yield* withL1(Installed, () => Effect.sync(() => processesMentioning("devnet-capture-").length))
        assert.strictEqual(forks, 0)
      }))

    it.effect("starts from the cache without forking again", () =>
      Effect.scoped(Effect.gen(function*() {
        const source = yield* SourceChain
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const directory = path.join(yield* fs.makeTempDirectoryScoped({ prefix: "devnet-capture-cache-" }), "cache")
        const declare = (url: string) =>
          Devnet.make("capture-cache").add({ l1: Chain.ethereum() }).enable(
            capture({
              chains: ["l1"],
              fork: { url, blockNumber: source.blockNumber },
              samples: samplesOf(source),
              contracts: contractsOf(source)
            })
          )

        const first = yield* withL1(declare(source.url), (l1) =>
          l1.use(() => l1.capture.token.read.balanceOf([holder])), {
          directory,
          mode: "use"
        })
        // Nothing listens there: a fork would fail to start.
        const second = yield* withL1(
          declare("http://127.0.0.1:9"),
          (l1) =>
            l1.use(() =>
              l1.capture.token.read.balanceOf([holder])
            ),
          { directory, mode: "use" }
        )

        assert.deepStrictEqual([first, second], [BigInt(1000), BigInt(1000)])
      })).pipe(Effect.provide(anvilServices)))

    it.effect("copies what a read script reads, and verifies each call it made", () =>
      Effect.gen(function*() {
        const source = yield* SourceChain
        class Read extends Devnet.make("capture-reads").add({ l1: Chain.ethereum() }).enable(
          capture({
            chains: ["l1"],
            fork: { url: source.url, blockNumber: source.blockNumber },
            reads: ({ client }) =>
              Promise.all([
                readContract(client, { address: source.vault, abi: vaultAbi, functionName: "owner" }),
                readContract(client, { address: source.vault, abi: vaultAbi, functionName: "totalAssets" })
              ]),
            contracts: contractsOf(source)
          })
        ) {}

        const copied = yield* withL1(Read, (l1) =>
          l1.use(() => Promise.all([l1.capture.vault.read.owner(), l1.capture.vault.read.totalAssets()])))
        const owner = yield* use(
          createClient({ transport: http(source.url) }),
          (client) =>
            readContract(client, { address: source.vault, abi: vaultAbi, functionName: "owner" })
        )

        // Only the read script's call reads the vault's owner slot: without it, the copy's owner would be zero.
        assert.notStrictEqual(BigInt(owner), BigInt(0))
        assert.deepStrictEqual(copied, [owner, BigInt(250)])
      }))

    it.effect("records the CCIP-Read answers a read script gets, and replays them on the chain's clients", () =>
      Effect.gen(function*() {
        const source = yield* SourceChain
        const query = toHex("alice.eth")
        const lookup = (client: Parameters<typeof readContract>[0]) =>
          readContract(client, { address: source.echo, abi: offchainEchoAbi, functionName: "lookup", args: [query] })
        class Offchain extends Devnet.make("capture-ccip").add({ l1: Chain.ethereum() }).enable(
          capture({
            chains: ["l1"],
            fork: { url: source.url, blockNumber: source.blockNumber },
            reads: ({ client }) => lookup(client),
            ccipRead: true
          })
        ) {}

        const before = source.gatewayRequests()
        const result = yield* withL1(Offchain, (l1) =>
          Effect.gen(function*() {
            const captured = source.gatewayRequests()
            return {
              answer: yield* l1.use((client) => lookup(client)),
              // An answer here would die the test: only the failure is expected.
              unrecorded: yield* l1.use((client) =>
                readContract(client, {
                  address: source.echo,
                  abi: offchainEchoAbi,
                  functionName: "lookup",
                  args: [toHex("bob.eth")]
                })
              ).pipe(Effect.flip, Effect.orDie),
              gateways: l1.capture.gateways.map((answer: { readonly response: Hex }) => answer.response),
              asked: source.gatewayRequests() - captured
            }
          }))

        assert.strictEqual(source.gatewayRequests() - before, 1)
        assert.deepStrictEqual(result.gateways, [gatewayAnswer(query)])
        // The unrecorded lookup fails closed: no request reaches the gateway.
        assert.strictEqual(result.asked, 0)
        assert.deepInclude(result.unrecorded.reason, {
          _tag: "GatewayUnrecorded",
          urls: [source.gatewayUrl],
          sender: getAddress(source.echo),
          data: toHex("bob.eth")
        })
        assert.strictEqual(
          result.answer,
          yield* use(createClient({ transport: http(source.url) }), (client) => lookup(client))
        )
      }))

    it.effect("matches a gateway listed in anySender by calldata alone, and lets others reach the network", () =>
      Effect.gen(function*() {
        const source = yield* SourceChain
        const query = toHex("alice.eth")
        const other: Address = "0x0000000000000000000000000000000000000b0b"
        class Senderless extends Devnet.make("capture-ccip-any-sender").add({ l1: Chain.ethereum() }).enable(
          capture({
            chains: ["l1"],
            fork: { url: source.url, blockNumber: source.blockNumber },
            reads: ({ client }) =>
              readContract(client, {
                address: source.echo,
                abi: offchainEchoAbi,
                functionName: "lookup",
                args: [query]
              }),
            ccipRead: { anySender: [source.gatewayUrl], network: true }
          })
        ) {}

        const result = yield* withL1(Senderless, (l1) =>
          Effect.promise(async () => {
            const request = l1.capture.ccipRead.request
            const urls = [source.gatewayUrl]
            const before = source.gatewayRequests()
            const recorded = await request({ sender: other, data: query, urls })
            const asked = source.gatewayRequests() - before
            const unrecorded = await request({ sender: other, data: toHex("bob.eth"), urls })
            return { recorded, asked, unrecorded, reached: source.gatewayRequests() - before }
          }))

        assert.deepStrictEqual(result, {
          recorded: gatewayAnswer(query),
          asked: 0,
          unrecorded: gatewayAnswer(toHex("bob.eth")),
          reached: 1
        })
      }))

    it.effect("captures into a running chain with runCapture", () =>
      Effect.gen(function*() {
        const source = yield* SourceChain
        class Target extends Devnet.make("capture-target").add({ l1: Chain.ethereum() }) {}

        const report = yield* withL1(Target, (l1) =>
          runCapture(
            {
              fork: { url: source.url, blockNumber: source.blockNumber },
              samples: samplesOf(source),
              contracts: contractsOf(source)
            },
            l1
          ).pipe(Effect.provide(anvilServices)))

        assert.deepStrictEqual(report.samples, [
          { label: "holder balance", verified: true },
          { label: "vault assets", verified: true }
        ])
        assert.deepStrictEqual(Object.keys(report.codeHashes), ["token", "vault"])
        assert.isAbove(report.slots, 1)
      }))
  })
})
