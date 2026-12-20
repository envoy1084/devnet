import { assert, describe, it } from "@effect/vitest"
import { use } from "devnet/effect/internal/chainUse"
import {
  ClientClosedError,
  devnetTransport,
  isDevnetTransport,
  makeTransportHandle,
  type TransportHandle
} from "devnet/viem"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schedule from "effect/Schedule"
import { randomBytes } from "node:crypto"
import * as net from "node:net"
import { createTestClient, pad, publicActions, toHex } from "viem"
import { foundry } from "viem/chains"

import { anvilServices, startAnvil } from "../anvil.test-utils.ts"

const clientOf = (handle: TransportHandle) =>
  createTestClient({ mode: "anvil", chain: foundry, transport: devnetTransport(handle), cacheTime: 0 }).extend(
    publicActions
  )

// A server that accepts connections and never answers, so a request stays in flight until it is aborted.
const silentServer = Effect.acquireRelease(
  Effect.callback<{ readonly url: string; readonly server: net.Server; readonly sockets: Set<net.Socket> }>(
    (resume) => {
      const sockets = new Set<net.Socket>()
      const server = net.createServer((socket) => void sockets.add(socket))
      server.listen({ host: "127.0.0.1", port: 0 }, () => {
        const { port } = server.address() as net.AddressInfo
        resume(Effect.succeed({ url: `http://127.0.0.1:${port}`, server, sockets }))
      })
    }
  ),
  ({ server, sockets }) =>
    Effect.callback<void>((resume) => {
      for (const socket of sockets) socket.destroy()
      server.close(() => resume(Effect.void))
    })
)

describe("devnetTransport", () => {
  it.live("puts the handle on client.transport.devnet and never retries", () =>
    Effect.gen(function*() {
      const anvil = yield* startAnvil()
      const handle = makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "l1", chainId: 31337 })

      const client = clientOf(handle)
      const blockNumber = yield* use(client, (c) => c.getBlockNumber())

      assert.strictEqual(client.transport.devnet, handle)
      assert.strictEqual(client.transport.retryCount, 0)
      assert.isTrue(isDevnetTransport(client))
      assert.strictEqual(blockNumber, BigInt(0))
      assert.deepStrictEqual(handle.rpcLog.entries().map((entry) => [entry.method, entry.outcome]), [
        ["eth_blockNumber", "ok"]
      ])
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))

  it.live("a request to a stopped node fails once, without retries", () =>
    Effect.gen(function*() {
      const url = yield* Effect.scoped(Effect.map(startAnvil(), (anvil) => anvil.rpcUrl))
      const handle = makeTransportHandle({ rpcUrl: url, chain: "l1", chainId: 31337 })

      const error = yield* Effect.flip(use(clientOf(handle), (c) => c.getBlockNumber()))

      assert.strictEqual(error.reason._tag, "TransportFailed")
      assert.deepStrictEqual(handle.rpcLog.entries().map((entry) => entry.outcome), ["error"])
    }).pipe(Effect.provide(anvilServices)))

  it.live("interrupting a call aborts its request, which is logged as aborted", () =>
    Effect.gen(function*() {
      const silent = yield* silentServer
      const handle = makeTransportHandle({ rpcUrl: silent.url, chain: "l1", chainId: 31337 })

      const result = yield* use(clientOf(handle), (c) => c.getBlockNumber()).pipe(Effect.timeoutOption("100 millis"))
      // The abort settles the request on a later tick; wait for the log to record it.
      const outcome = yield* Effect.sync(() => handle.rpcLog.entries()[0]?.outcome).pipe(
        Effect.repeat({ until: (outcome) => outcome !== "pending", schedule: Schedule.spaced("5 millis") }),
        Effect.timeout("2 seconds")
      )

      assert.isTrue(Option.isNone(result))
      assert.strictEqual(outcome, "aborted")
    }).pipe(Effect.scoped))

  it.live("after close, requests throw ClientClosedError without being sent", () =>
    Effect.gen(function*() {
      const anvil = yield* startAnvil()
      const handle = makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "l1", chainId: 31337 })

      handle.close()
      const error = yield* Effect.flip(use(clientOf(handle), (c) => c.getBlockNumber()))

      assert.isTrue(handle.closed)
      assert.strictEqual(error.chain, "l1")
      assert.strictEqual(error.reason._tag, "TransportFailed")
      assert.isTrue(error.cause instanceof ClientClosedError)
      assert.include(error.message, "chain l1 is closed")
      assert.deepStrictEqual(handle.rpcLog.entries(), [])
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))

  it.live("the log redacts URLs in parameters and keeps the last calls", () =>
    Effect.gen(function*() {
      const anvil = yield* startAnvil()
      const handle = makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "l1", chainId: 31337, logSize: 3 })
      const client = clientOf(handle)

      yield* Effect.ignore(use(client, (c) =>
        c.request({
          method: "anvil_setRpcUrl" as never,
          params: ["https://user:pass@rpc.example.com/v2/KEY0123456789?apikey=SECRET42"] as never
        })))
      const redacted = handle.rpcLog.entries()[0]!.params
      yield* Effect.repeat(use(client, (c) => c.getChainId()), { times: 3 })

      assert.strictEqual(redacted, `["https://rpc.example.com"]`)
      assert.deepStrictEqual(handle.rpcLog.entries().map((entry) => entry.method), [
        "eth_chainId",
        "eth_chainId",
        "eth_chainId"
      ])
      assert.deepStrictEqual(handle.rpcLog.tail(1).map((entry) => entry.id), [5])
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))

  it.live("reads a response over viem's 10 MiB default, such as a large state dump", () =>
    Effect.gen(function*() {
      const anvil = yield* startAnvil()
      const handle = makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "l1", chainId: 31337 })
      const client = clientOf(handle)
      // Random code does not compress, so 6 MiB of it dumps to more than 10 MiB of hex.
      yield* Effect.forEach(Array.from({ length: 24 }, (_, index) => index + 1), (index) =>
        use(client, (c) =>
          c.setCode({ address: pad(toHex(index), { size: 20 }), bytecode: toHex(randomBytes(256 * 1024)) })), {
        discard: true
      })

      const dump = yield* use(client, (c) =>
        c.dumpState())

      assert.isAbove(dump.length, 10 * 1024 * 1024)
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))

  it.live("the log truncates large parameters to 2048 characters", () =>
    Effect.gen(function*() {
      const anvil = yield* startAnvil()
      const handle = makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "l1", chainId: 31337 })
      const client = clientOf(handle)
      const code = `0x${"ab".repeat(20_000)}` as const

      yield* use(client, (c) => c.setCode({ address: "0x00000000000000000000000000000000000000aa", bytecode: code }))
      const params = handle.rpcLog.entries()[0]!.params

      assert.strictEqual(params.length, 2049)
      assert.isTrue(params.startsWith(`["0x00000000000000000000000000000000000000aa","0xabab`))
      assert.isTrue(params.endsWith("…"))
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))
})
