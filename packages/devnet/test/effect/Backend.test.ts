import { assert, describe, it } from "@effect/vitest"
import * as Backend from "devnet/effect/Backend"
import type * as DevnetError from "devnet/effect/DevnetError"
import * as Logs from "devnet/effect/Logs"
import * as Readiness from "devnet/effect/Readiness"
import * as ResourceBudget from "devnet/effect/ResourceBudget"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as net from "node:net"

import { fixtureBackend, fixtureSpec, installedAnvil, isAlive, liveServices } from "../processes.test-utils.ts"

const fixtures = Layer.provideMerge(fixtureBackend, liveServices)
const processes = Layer.provideMerge(Backend.layerProcess, liveServices)

const rpc = (url: string, method: string) =>
  Effect.promise(() =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [] })
    }).then((response) => response.json() as Promise<{ readonly result?: unknown }>)
  )

const post = (url: string, path: string) =>
  Effect.promise(() => fetch(new URL(path, url), { method: "POST" }).then((response) => response.text()))

// The first number printed after `prefix` in the logs, waiting for it if needed.
const printed = (logs: Logs.Logs, prefix: string) =>
  logs.lines.pipe(
    Stream.filter((line) => line.line.startsWith(prefix)),
    Stream.runHead,
    Effect.map((line) => Number(Option.getOrThrow(line).line.slice(prefix.length)))
  )

const anvilSpec = Effect.fnUntraced(function*(args: ReadonlyArray<string> = []) {
  const binary = yield* installedAnvil
  const spec: Backend.Spec = {
    engine: "anvil",
    name: "anvil",
    chain: "l1",
    binary,
    args: ["--port", "0", "--host", "127.0.0.1", "--threads", "1", ...args],
    port: { _tag: "Discover" },
    readiness: Readiness.all(Readiness.logLine(/^Listening on /), Readiness.rpc())
  }
  return spec
})

describe("Backend", () => {
  describe("supervision", () => {
    it.live("discovers the rpc url from the listening line", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend

        const node = yield* backend.start(yield* fixtureSpec("rpcServer", [], { readiness: Readiness.rpc() }))

        assert.match(node.rpcUrl, /^http:\/\/127\.0\.0\.1:\d+$/)
        assert.strictEqual(node.wsUrl, node.rpcUrl.replace("http", "ws"))
        assert.strictEqual((yield* rpc(node.rpcUrl, "eth_chainId")).result, "0x7a69")
      }).pipe(Effect.scoped, Effect.provide(fixtures)))

    it.live("a crash before readiness fails with ProcessCrashed and the output tail", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend

        const error = yield* Effect.flip(backend.start(yield* fixtureSpec("rpcServer", ["--exit-on-start", "7"])))

        const reason = error.reason as DevnetError.ProcessCrashed
        assert.strictEqual(reason._tag, "ProcessCrashed")
        assert.strictEqual(reason.phase, "Startup")
        assert.strictEqual(reason.exitCode, 7)
        assert.include([...reason.outputTail], "fatal: cannot start")
      }).pipe(Effect.scoped, Effect.provide(fixtures)))

    it.live("a readiness timeout fails with StartupTimeout and stops the process", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend
        const spec = yield* fixtureSpec("rpcServer", ["--print-pid", "--chain-id", "0x1"], {
          readiness: Readiness.rpc({ expect: (id) => id === "0x7a69" })
        })

        const error = yield* Effect.flip(Effect.scoped(backend.start(spec)))

        const reason = error.reason as DevnetError.StartupTimeout
        assert.strictEqual(reason._tag, "StartupTimeout")
        const pid = Number(reason.lastOutput.find((line) => line.startsWith("pid "))!.slice(4))
        assert.isFalse(isAlive(pid))
      }).pipe(Effect.provideService(Readiness.Timeout, "300 millis"), Effect.provide(fixtures)))

    it.live("interrupting a start during readiness stops the process", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend
        const started = yield* Deferred.make<number>()
        const spec = yield* fixtureSpec("rpcServer", ["--print-pid"], {
          readiness: Readiness.custom("never ready", (target) =>
            Effect.andThen(
              Effect.flatMap(printed(target.logs, "pid "), (pid) => Deferred.succeed(started, pid)),
              Effect.never
            ))
        })

        const starting = yield* Effect.forkChild(Effect.scoped(backend.start(spec)))
        const pid = yield* Deferred.await(started)
        yield* Fiber.interrupt(starting)

        assert.isFalse(isAlive(pid))
      }).pipe(Effect.provide(fixtures)))

    it.live("start holds the process cost in the budget until its scope closes", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend
        const budget = yield* ResourceBudget.ResourceBudget
        const first = yield* Scope.make()
        yield* Scope.provide(first)(backend.start(yield* fixtureSpec("rpcServer")))
        const secondReady = yield* Deferred.make<void>()

        const second = yield* Effect.forkChild(
          Effect.scoped(
            Effect.andThen(backend.start(yield* fixtureSpec("rpcServer")), Deferred.succeed(secondReady, undefined))
          )
        )
        const availableWhileFirstRuns = yield* budget.available
        yield* Effect.yieldNow
        const secondWaited = !(yield* Deferred.isDone(secondReady))
        yield* Scope.close(first, Exit.void)
        yield* Deferred.await(secondReady)
        yield* Fiber.join(second)

        assert.strictEqual(availableWhileFirstRuns, 0)
        assert.isTrue(secondWaited)
      }).pipe(Effect.provide(fixtures), Effect.provide(ResourceBudget.layer({ capacity: 1 }))))

    it.live("fails with PortUnavailable when a fixed port is taken", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend
        const server = yield* Effect.acquireRelease(
          Effect.callback<net.Server>((resume) => {
            const server = net.createServer()
            server.listen({ host: "127.0.0.1", port: 0 }, () => resume(Effect.succeed(server)))
          }),
          (server) => Effect.callback<void>((resume) => void server.close(() => resume(Effect.void)))
        )
        const port = (server.address() as net.AddressInfo).port

        const error = yield* Effect.flip(
          backend.start(yield* fixtureSpec("rpcServer", ["--port", String(port)], { port: { _tag: "Fixed", port } }))
        )

        assert.strictEqual(error.reason._tag, "PortUnavailable")
        assert.strictEqual(error.module, "Backend")
      }).pipe(Effect.scoped, Effect.provide(fixtures)))

    it.live("maps a missing binary to BinaryNotFound", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend
        const spec = yield* fixtureSpec("rpcServer")

        const error = yield* Effect.flip(
          backend.start({ ...spec, binary: { ...spec.binary, path: "/nonexistent/anvil" } })
        )

        assert.strictEqual(error.reason._tag, "BinaryNotFound")
      }).pipe(Effect.scoped, Effect.provide(fixtures)))

    it.live("rejects engines the backend does not support", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend

        const error = yield* Effect.flip(backend.start(yield* fixtureSpec("rpcServer")))

        assert.strictEqual(error.reason._tag, "Unsupported")
        assert.strictEqual(error.message, "[test] engine node is not supported by process")
      }).pipe(Effect.scoped, Effect.provide(processes)))
  })

  describe("process termination", () => {
    it.live("escalates to SIGKILL after ForceKillAfter when SIGTERM is ignored", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend

        const pid = yield* Effect.scoped(
          Effect.map(backend.start(yield* fixtureSpec("ignoreSigterm")), (node) => node.pid!)
        )

        assert.isFalse(isAlive(pid))
      }).pipe(Effect.provideService(Backend.ForceKillAfter, "200 millis"), Effect.provide(fixtures)))

    it.live("stops the whole process group, grandchildren included", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend

        const [pid, grandchild] = yield* Effect.scoped(Effect.gen(function*() {
          const node = yield* backend.start(yield* fixtureSpec("spawnGrandchild"))
          return [node.pid!, yield* printed(node.logs, "grandchild ")] as const
        }))

        assert.isFalse(isAlive(pid))
        assert.isFalse(isAlive(grandchild))
      }).pipe(Effect.provide(fixtures)))

    it.live("extends the inherited environment and redacts secret arguments", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend
        const spec = yield* fixtureSpec("printEnv", [Redacted.make("--secret-argument")], {
          env: { DEVNET_TEST_VALUE: Redacted.make("from-env") }
        })

        const node = yield* backend.start(spec)

        const output = yield* Logs.tailText(node.logs)
        assert.include([...output], "PATH set: true")
        assert.include([...output], "DEVNET_TEST_VALUE=from-env")
        assert.strictEqual(node.argv.at(-1), "<redacted>")
        assert.notInclude(JSON.stringify(node), "--secret-argument")
      }).pipe(Effect.scoped, Effect.provide(fixtures)))
  })

  describe("anvil", () => {
    it.live("starts anvil on port 0 and answers eth_chainId", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend
        const spec = yield* anvilSpec(["--chain-id", "901"])

        const node = yield* backend.start({
          ...spec,
          readiness: Readiness.all(
            Readiness.logLine(/^Listening on /),
            Readiness.rpc({ expect: (id) => id === "0x385" })
          )
        })

        assert.strictEqual((yield* rpc(node.rpcUrl, "eth_chainId")).result, "0x385")
        assert.include([...yield* Logs.tailText(node.logs)], `Listening on 127.0.0.1:${node.port}`)
        assert.isTrue(Option.getOrThrow(yield* node.memory) > 0)
        assert.isTrue(yield* node.isRunning)
      }).pipe(Effect.scoped, Effect.provide(processes)))

    it.live("closing the scope stops anvil and frees its port", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend

        const node = yield* Effect.scoped(backend.start(yield* anvilSpec()))

        assert.isFalse(isAlive(node.pid!))
        const refused = yield* Effect.promise(() => fetch(node.rpcUrl).then(() => false, () => true))
        assert.isTrue(refused)
      }).pipe(Effect.provide(processes)))
  })

  describe("crashes", () => {
    it.live("a SIGKILL after readiness fails crashed with ProcessCrashed Running and the signal", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend
        const node = yield* backend.start(yield* anvilSpec())

        globalThis.process.kill(node.pid!, "SIGKILL")
        const error = yield* Effect.flip(node.crashed)

        const reason = error.reason as DevnetError.ProcessCrashed
        assert.strictEqual(reason.phase, "Running")
        assert.strictEqual(reason.signal, "SIGKILL")
        assert.strictEqual(error.chain, "l1")
      }).pipe(Effect.scoped, Effect.provide(processes)))

    it.live("a non-zero exit after readiness reports its code", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend
        const node = yield* backend.start(yield* fixtureSpec("rpcServer", ["--exit-code", "3"]))

        yield* post(node.rpcUrl, "/exit")
        const error = yield* Effect.flip(node.crashed)

        assert.strictEqual((error.reason as DevnetError.ProcessCrashed).exitCode, 3)
      }).pipe(Effect.scoped, Effect.provide(fixtures)))

    it.live("teardown is never reported as a crash", () =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend
        const reported = yield* Deferred.make<DevnetError.DevnetError>()

        const node = yield* Effect.scoped(Effect.gen(function*() {
          const node = yield* backend.start(yield* anvilSpec())
          yield* Effect.forkDetach(
            Effect.flatMap(Effect.flip(node.crashed), (error) => Deferred.succeed(reported, error))
          )
          return node
        }))
        yield* node.exited

        assert.isFalse(yield* Deferred.isDone(reported))
      }).pipe(Effect.provide(processes)))
  })
})
