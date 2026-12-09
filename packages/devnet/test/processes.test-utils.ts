import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Backend from "devnet/effect/Backend"
import * as Binary from "devnet/effect/Binary"
import * as ProcessLaunch from "devnet/effect/internal/processLaunch"
import * as ProcessRegistry from "devnet/effect/internal/processRegistry"
import * as Logs from "devnet/effect/Logs"
import * as Ports from "devnet/effect/Ports"
import * as Readiness from "devnet/effect/Readiness"
import * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import type * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import type * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as SemVer from "effect/SemVer"
import * as SemVerRange from "effect/SemVerRange"
import * as Stream from "effect/Stream"
import * as path from "node:path"

/** The absolute path of a program in `test/fixtures/`. */
export const fixture = (name: string): string => path.join(import.meta.dirname, "fixtures", `${name}.fixture.ts`)

/**
 * Spawns a fixture program with this Node binary, owned by the current scope: closing the scope signals its process
 * group and kills it one second later if it is still running.
 */
export const spawnFixture = (
  name: string,
  args: ReadonlyArray<string> = [],
  env?: Readonly<Record<string, string>> | undefined
) =>
  ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
    spawner.spawn(
      ChildProcess.make(globalThis.process.execPath, [fixture(name), ...args], {
        forceKillAfter: "1 second",
        extendEnv: true,
        env: env === undefined ? undefined : { ...env }
      })
    )
  )

/** Spawns any binary, owned by the current scope, with the same kill policy as `spawnFixture`. */
export const spawn = (command: string, args: ReadonlyArray<string>) =>
  ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
    spawner.spawn(ChildProcess.make(command, args, { forceKillAfter: "1 second" }))
  )

/** Node's process services for tests that start real processes. */
export const provideNode = <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.provide(self, NodeServices.layer)

/** The anvil the tests run: `DEVNET_ANVIL_BINARY`, else the one on `PATH`. */
export const anvilBinary: string = globalThis.process.env["DEVNET_ANVIL_BINARY"] ?? "anvil"

/**
 * Starts a fixture program and describes it as a readiness target: its output pumped into logs, its `rpc`
 * endpoint read from its "Listening on" line, and its exit.
 */
export const fixtureTarget = Effect.fnUntraced(function*(name: string, args: ReadonlyArray<string> = []) {
  const logs = yield* Logs.make({ source: name })
  const child = yield* spawnFixture(name, args)
  yield* Effect.forkScoped(Logs.pump(logs, child.stdout, { stream: "stdout" }))
  yield* Effect.forkScoped(Logs.pump(logs, child.stderr, { stream: "stderr" }))

  const url = logs.lines.pipe(
    Stream.map((line) => Ports.parseListening(line.line)),
    Stream.filter(Option.isSome),
    Stream.runHead,
    Effect.map((found) => Ports.toUrl(Option.getOrThrow(Option.flatten(found)))),
    Effect.orDie
  )

  const target: Readiness.Target = {
    process: name,
    chain: undefined,
    logs,
    endpoint: () => url,
    exited: child.exitStatus.pipe(
      Effect.map((status) => ({
        pid: child.pid,
        exitCode: status._tag === "Exited" ? status.code : undefined,
        signal: status._tag === "Signaled" ? status.signal : undefined
      })),
      Effect.orDie
    )
  }
  return { child, logs, target, url }
})

/** Node itself as a resolvable binary, so fixture programs run through the same `Binary` and `Backend` code. */
export const nodeSpec: Binary.Spec = {
  name: "node",
  env: "DEVNET_TEST_NODE_BINARY",
  foundry: false,
  versionArgs: ["--version"],
  parseVersion: (output) =>
    Option.map(Option.getSuccess(SemVer.parse(output.trim().replace(/^v/, ""))), (version) => ({
      version,
      text: output.trim(),
      commit: undefined
    })),
  range: Result.getOrThrow(SemVerRange.parse(">=22.0.0")),
  tested: "99.0.0",
  hint: "use Node 22 or newer",
  download: undefined
}

/**
 * A backend that runs fixture programs with the process backend's own launch code; `layerProcess` itself only
 * starts anvil.
 */
export const fixtureBackend: Layer.Layer<
  Backend.Backend,
  never,
  ChildProcessSpawner.ChildProcessSpawner | HttpClient.HttpClient | Ports.Ports | FileSystem.FileSystem | Path.Path
> = Layer.effect(
  Backend.Backend,
  Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    return yield* Backend.make({
      kind: "process",
      supports: () => true,
      launch: (spec) =>
        ProcessLaunch.launch({
          name: spec.name,
          chain: spec.chain,
          command: spec.binary.path,
          args: spec.args,
          env: spec.env,
          cwd: spec.cwd
        }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner))
    })
  })
)

/** A backend spec for a fixture program, ready once it prints its listening line. */
export const fixtureSpec = Effect.fnUntraced(function*(
  name: string,
  args: ReadonlyArray<string | Redacted.Redacted<string>> = [],
  overrides: Partial<Backend.Spec> = {}
) {
  const node = yield* Binary.resolve(nodeSpec, { explicit: globalThis.process.execPath })
  const spec: Backend.Spec = {
    engine: "node",
    name,
    chain: "test",
    binary: node,
    args: [fixture(name), ...args],
    port: { _tag: "Discover" },
    readiness: Readiness.logLine(/^Listening on /),
    ...overrides
  }
  return spec
})

/** Whether a process is running (one under another user counts), checked once after the event that decides it. */
export const isAlive: (pid: number) => boolean = ProcessRegistry.exists

/** The services `liveServices` provides. */
export type LiveServices =
  | Binary.Binary
  | Ports.Ports
  | NodeServices.NodeServices
  | HttpClient.HttpClient
  | Digest.Digest

/** Every platform service the process tests need: Node, fetch, digests, ports and binaries. */
export const liveServices: Layer.Layer<LiveServices> = Layer.provideMerge(
  Layer.mergeAll(Binary.layer, Ports.layer),
  Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer, Digest.layerWebCrypto)
)

/** The anvil installed on this machine. */
export const installedAnvil = Binary.resolve(Binary.anvil, { explicit: globalThis.process.env["DEVNET_ANVIL_BINARY"] })
