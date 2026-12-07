import { assert, describe, it } from "@effect/vitest"
import {
  ClientClosedError,
  devnetTransport,
  isDevnetTransport,
  makeTransportHandle,
  type TransportHandle
} from "devnet/viem"
import * as Effect from "effect/Effect"
import * as net from "node:net"
import { createTestClient, publicActions } from "viem"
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
      const blockNumber = yield* Effect.promise(() => client.getBlockNumber())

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

      const error = yield* Effect.flip(Effect.tryPromise(() => clientOf(handle).getBlockNumber()))

      assert.isDefined(error)
      assert.deepStrictEqual(handle.rpcLog.entries().map((entry) => entry.outcome), ["error"])
    }).pipe(Effect.provide(anvilServices)))

  it.live("an aborted request rejects with the abort reason and is logged as aborted", () =>
    Effect.gen(function*() {
      const silent = yield* silentServer
      const handle = makeTransportHandle({ rpcUrl: silent.url, chain: "l1", chainId: 31337 })
      const controller = new AbortController()
      const reason = new Error("test finished")

      const pending = clientOf(handle).scope({ signal: controller.signal }).getBlockNumber()
      const rejected = pending.then(() => undefined, (error: unknown) => error)
      controller.abort(reason)
      const error = yield* Effect.promise(() => rejected)

      assert.strictEqual(error, reason)
      assert.deepStrictEqual(handle.rpcLog.entries().map((entry) => entry.outcome), ["aborted"])
    }).pipe(Effect.scoped))

  it.live("after close, requests throw ClientClosedError without being sent", () =>
    Effect.gen(function*() {
      const anvil = yield* startAnvil()
      const handle = makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "l1", chainId: 31337 })

      handle.close()
      const error = yield* Effect.flip(Effect.tryPromise({
        try: () => clientOf(handle).getBlockNumber(),
        catch: (cause) => cause
      }))

      assert.isTrue(handle.closed)
      assert.isTrue(error instanceof ClientClosedError)
      assert.include((error as ClientClosedError).message, "chain l1 is closed")
      assert.deepStrictEqual(handle.rpcLog.entries(), [])
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))

  it.live("the log redacts URLs in parameters and keeps the last calls", () =>
    Effect.gen(function*() {
      const anvil = yield* startAnvil()
      const handle = makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "l1", chainId: 31337, logSize: 3 })
      const client = clientOf(handle)

      yield* Effect.promise(() =>
        client.request({
          method: "anvil_setRpcUrl" as never,
          params: ["https://user:pass@rpc.example.com/v2/KEY0123456789?apikey=SECRET42"] as never
        }).catch(() => undefined)
      )
      const redacted = handle.rpcLog.entries()[0]!.params
      for (let index = 0; index < 4; index++) yield* Effect.promise(() => client.getChainId())

      assert.strictEqual(redacted, `["https://rpc.example.com"]`)
      assert.deepStrictEqual(handle.rpcLog.entries().map((entry) => entry.method), [
        "eth_chainId",
        "eth_chainId",
        "eth_chainId"
      ])
      assert.deepStrictEqual(handle.rpcLog.tail(1).map((entry) => entry.id), [5])
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))
})
