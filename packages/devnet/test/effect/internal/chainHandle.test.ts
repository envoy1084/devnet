import { assert, describe, it } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import { startChain } from "devnet/effect/internal/chainHandle"
import { RpcTracing } from "devnet/effect/internal/rpcTracing"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import * as Tracer from "effect/Tracer"
import { parseEther } from "viem"

import { anvilServices } from "../../anvil.test-utils.ts"
import { isRefused } from "../../http.test-utils.ts"

const keyless = "0x000000000000000000000000000000000000dEaD"

// One chain of a devnet named "local", started in the current scope; invalidations go to the returned queue.
const start = Effect.fnUntraced(function*(declaration: Chain.Declaration = Chain.ethereum({ chainId: 31337 })) {
  const fs = yield* FileSystem.FileSystem
  const directory = yield* fs.makeTempDirectoryScoped()
  const invalidations = yield* Queue.unbounded<"crash" | "restart">()
  const running = yield* startChain({
    devnet: "local",
    name: "l1",
    declaration,
    chainId: declaration.chainId,
    parentChainId: undefined,
    isParent: false,
    directory,
    options: {},
    onInvalidate: (cause) => Queue.offer(invalidations, cause).pipe(Effect.asVoid)
  })
  return { ...running, invalidations }
})

const statusOf = (handle: Chain.Handle, tag: Chain.Status["_tag"]) =>
  handle.statusChanges.pipe(
    Stream.filter((status) => status._tag === tag),
    Stream.runHead,
    Effect.map(Option.getOrThrow)
  )

describe("startChain", () => {
  it.live("starts a running chain whose client and verbs reach it", () =>
    Effect.gen(function*() {
      const { handle } = yield* start()
      const chainId = yield* handle.use((client) => client.getChainId())
      const before = yield* handle.use((client) => client.getBlockNumber())
      yield* handle.mine({ blocks: 2 })
      yield* handle.setBalance({ address: keyless, value: parseEther("2") })
      const { receipt } = yield* handle.send({ to: keyless, value: BigInt(1) })
      const after = yield* handle.use((client) => client.getBlockNumber())
      const balance = yield* handle.use((client) => client.getBalance({ address: keyless }))

      assert.isTrue(Chain.isHandle(handle))
      assert.strictEqual(chainId, handle.chainId)
      assert.strictEqual(handle.client.transport.devnet.rpcUrl, handle.rpcUrl)
      assert.strictEqual(handle.client.account?.address, handle.accounts[0]!.address)
      assert.strictEqual((yield* handle.status)._tag, "Running")
      assert.strictEqual(receipt.status, "success")
      assert.strictEqual(after, before + BigInt(3))
      assert.strictEqual(balance, parseEther("2") + BigInt(1))
      assert.deepStrictEqual(handle.toJSON(), {
        _id: "Chain.Handle",
        devnet: "local",
        name: "l1",
        chainId: 31337,
        hardfork: handle.hardfork,
        rpcUrl: handle.rpcUrl
      })
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))

  it.live("a killed node is Crashed, with its output, and invalidates the chain", () =>
    Effect.gen(function*() {
      const { handle, invalidations, node } = yield* start()
      const crashed = yield* Effect.forkChild(statusOf(handle, "Crashed"))
      const { pid } = yield* node
      globalThis.process.kill(pid!, "SIGKILL")
      const status = yield* Fiber.join(crashed)

      assert.strictEqual(yield* Queue.take(invalidations), "crash")
      assert.strictEqual(status._tag, "Crashed")
      if (status._tag !== "Crashed") return
      assert.strictEqual(status.signal, "SIGKILL")
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))

  it.live("restart keeps the URL and the client, with a new node", () =>
    Effect.gen(function*() {
      const { handle, instanceId, invalidations } = yield* start()
      const before = yield* instanceId
      yield* handle.mine({ blocks: 3 })
      yield* handle.restart
      const after = yield* instanceId
      const blockNumber = yield* handle.use((client) => client.getBlockNumber())

      assert.notStrictEqual(after, before)
      assert.strictEqual(blockNumber, BigInt(0))
      assert.strictEqual((yield* handle.status)._tag, "Running")
      assert.strictEqual(yield* Queue.take(invalidations), "restart")
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))

  it.live("after its scope closes the node is gone and the client refuses requests", () =>
    Effect.gen(function*() {
      const handle = yield* Effect.scoped(Effect.map(start(), (running) => running.handle))
      const error = yield* Effect.flip(handle.use((client) => client.getBlockNumber()))

      assert.strictEqual((yield* handle.status)._tag, "Stopped")
      assert.strictEqual(error.reason._tag, "TransportFailed")
      assert.isTrue(yield* isRefused(handle.rpcUrl))
    }).pipe(Effect.provide(anvilServices)))

  it.live("with RpcTracing, each request is a span under the use that sent it", () =>
    Effect.gen(function*() {
      const spans: Array<Tracer.Span> = []
      const recording = Tracer.make({
        span(options) {
          const span = Tracer.nativeTracer.span(options)
          spans.push(span)
          return span
        }
      })
      yield* Effect.gen(function*() {
        const { handle } = yield* start()
        yield* handle.use((client) => client.getChainId())
      }).pipe(
        Effect.provideService(Tracer.Tracer, recording),
        Effect.provideService(RpcTracing, true)
      )
      const request = spans.find((span) => span.name === "rpc eth_chainId")
      const parent = request === undefined ? undefined : Option.getOrUndefined(request.parent)

      assert.isDefined(request)
      assert.strictEqual((parent as Tracer.Span | undefined)?.name, "viem.use")
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))
})
