/**
 * The Alto bundler backend: one patched Alto process per EntryPoint (Alto validates factories correctly only when it
 * serves a single one) behind one router URL, their flush, and how they catch up after a revert.
 *
 * @since 0.0.1
 */
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Schedule from "effect/Schedule"
import * as Scope from "effect/Scope"
import * as Fs from "node:fs"
import * as Os from "node:os"
import * as Path from "node:path"
import { pathToFileURL } from "node:url"
import { custom, http, keccak256, parseEther, toHex } from "viem"
import { formatUserOperation, getUserOperationHash } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import * as Alto from "../../Alto.ts"
import type * as Bundler from "../../Bundler.ts"
import type * as Chain from "../../Chain.ts"
import * as DevnetError from "../../DevnetError.ts"
import type * as Isolation from "../../Isolation.ts"
import * as Readiness from "../../Readiness.ts"
import * as Sidecar from "../../Sidecar.ts"
import { makeResyncGate } from "../bundler/resyncGate.ts"
import { serveRouter } from "../bundler/router.ts"
import { type AltoInstall, preflight } from "./preflight.ts"

const failed = (operation: string, description: string, cause?: unknown) =>
  new DevnetError.DevnetError({
    module: "Alto",
    method: operation,
    reason: new DevnetError.BundlerFailed({ bundler: "alto", operation, description, cause })
  })

const unsupported = (capability: string, engine: string) =>
  new DevnetError.DevnetError({
    module: "Alto",
    method: "start",
    reason: new DevnetError.Unsupported({ capability, engine })
  })

const call = (url: string, method: string, params: ReadonlyArray<unknown> = []) =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
      })
      const reply = (await response.json()) as {
        readonly result?: unknown
        readonly error?: { readonly message: string }
      }
      if (reply.error !== undefined) throw new Error(reply.error.message)
      return reply.result
    },
    catch: (cause) => failed(method, (cause as Error).message, cause)
  })

const keyOf = (label: string) => keccak256(toHex(label))

const chainTypeOf = (chain: Chain.Handle<string, any>) => {
  if (chain.family === "opStack" || chain.family === "base") return Effect.succeed("op-stack" as const)
  if (chain.family === "tempo" || chain.family === "monad") {
    return Effect.fail(unsupported("bundler:alto", `${chain.family} chains in this release`))
  }
  return Effect.succeed("default" as const)
}

// Receipts land as soon as the bundle is mined; the wait is bounded so a stuck bundle fails instead of hanging.
const receiptTimeout = Duration.seconds(10)
const receiptInterval = Duration.millis(25)

type EntryPoint = Bundler.BackendInput["entryPoints"][number]

interface Instance {
  readonly entryPoint: EntryPoint
  readonly url: () => string
  readonly restart: Effect.Effect<void, DevnetError.DevnetError>
}

interface InstanceContext {
  readonly sidecar: Sidecar.Sidecar["Service"]
  readonly install: AltoInstall
  readonly chain: Chain.Handle<string, any>
  readonly chainType: "default" | "op-stack"
  readonly options: Alto.Options
  readonly directory: string
}

// One Alto for one EntryPoint, in a scope of its own, so a restart replaces it on the same port.
const startInstance = Effect.fnUntraced(function*(context: InstanceContext, entryPoint: EntryPoint) {
  const { chain, install } = context
  // Alto 0.0.21's safe-mode simulation of EntryPoint 0.6 does not run on anvil ("simulateCall must revert"): that
  // EntryPoint's operations are validated without the tracer, and the log says so.
  const unsafe06 = entryPoint.version === "0.6" && (context.options.safeMode ?? true)
  const options: Alto.Options = unsafe06 ? { ...context.options, safeMode: false } : context.options
  if (unsafe06) {
    yield* Effect.logWarning(
      `devnet: alto validates EntryPoint 0.6 operations on chain "${chain.name}" without safe mode, which does not run on anvil`
    )
  }
  const label = `devnet/aa/alto/${chain.name}/${entryPoint.version}`
  const executorKeys = Array.from(
    { length: options.executors ?? 3 },
    (_, index) => keyOf(`${label}/executor/${index}`)
  )
  const utilityKey = keyOf(`${label}/utility`)
  // Funded without a transaction, before the devnet's baseline: reverts never take it back.
  yield* Effect.forEach(
    [...executorKeys, utilityKey],
    (key) => chain.setBalance({ address: privateKeyToAccount(key).address, value: parseEther("1000") }),
    { discard: true }
  )
  const configFile = Path.join(context.directory, `alto-${entryPoint.version}.json`)
  const writeConfig = (port: number) =>
    Effect.sync(() =>
      Fs.writeFileSync(
        configFile,
        JSON.stringify({
          ...Alto.config({
            rpcUrl: chain.rpcUrl,
            entryPoints: [entryPoint.address],
            executorKeys,
            utilityKey,
            chainType: context.chainType,
            options
          }),
          port
        }),
        { mode: 0o600 }
      )
    )
  const spec = (port: number | "discover"): Sidecar.Spec => ({
    name: `alto-${entryPoint.version}`,
    chain: chain.name,
    command: {
      binary: process.execPath,
      args: () => ["--import", pathToFileURL(install.hooks).href, install.entry, "--config", configFile],
      env: {
        DEVNET_ALTO_ROOT: install.root,
        DEVNET_ALTO_TIME_SOURCE: options.timeSource ?? "chain",
        DEVNET_ALTO_FULL_RESET: "1",
        DEVNET_ALTO_HOST: "127.0.0.1"
      }
    },
    ports: { rpc: port },
    endpoints: (ports, host) => ({ rpc: `http://${host}:${ports["rpc"]}` }),
    readiness: Readiness.all(Readiness.http({ endpoint: "rpc", path: "/health" }), Readiness.rpc({ endpoint: "rpc" })),
    cost: 1
  })
  const run = Effect.fnUntraced(function*(port: number | "discover") {
    yield* writeConfig(port === "discover" ? 0 : port)
    const scope = yield* Scope.make()
    const handle = yield* context.sidecar.run(spec(port)).pipe(
      Scope.provide(scope),
      Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause)))
    )
    return { scope, handle }
  })
  let running = yield* run("discover")
  yield* Effect.addFinalizer(() => Effect.suspend(() => Scope.close(running.scope, Exit.void)))
  const port = running.handle.ports["rpc"]!
  const url = running.handle.endpoints["rpc"]!

  const chainId = Number(yield* call(url, "eth_chainId"))
  const served = (yield* call(url, "eth_supportedEntryPoints")) as ReadonlyArray<string>
  if (chainId !== chain.chainId || served.join().toLowerCase() !== entryPoint.address.toLowerCase()) {
    return yield* failed("start", `serves chain ${chainId} and ${served.join(", ")}, not what devnet declared`)
  }
  const instance: Instance = {
    entryPoint,
    url: () => url,
    restart: Effect.gen(function*() {
      yield* Scope.close(running.scope, Exit.void)
      running = yield* run(port)
    })
  }
  return instance
})

/**
 * Starts Alto for one chain: an instance per EntryPoint, behind a router at the bundler's URL.
 *
 * @internal
 */
export const start = (
  input: Bundler.BackendInput
): Effect.Effect<Bundler.Started, DevnetError.DevnetError, Scope.Scope> =>
  Effect.gen(function*() {
    const options = (input.options ?? {}) as Alto.Options
    const { chain } = input
    if ((options.executors ?? 3) < 3) {
      return yield* new DevnetError.DevnetError({
        module: "Alto",
        method: "start",
        reason: new DevnetError.InvalidConfig({ path: "alto.executors", description: "must be at least 3" })
      })
    }
    const sidecar = yield* Effect.serviceOption(Sidecar.Sidecar)
    if (Option.isNone(sidecar)) {
      return yield* unsupported("bundler:alto", "a devnet without the Sidecar service; provide Sidecar.layerProcess")
    }
    const chainType = yield* chainTypeOf(chain)
    const install = yield* preflight()
    const directory = yield* Effect.acquireRelease(
      Effect.sync(() => Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-alto-"))),
      (path) => Effect.sync(() => Fs.rmSync(path, { recursive: true, force: true }))
    )
    const context: InstanceContext = { sidecar: sidecar.value, install, chain, chainType, options, directory }
    const instances = yield* Effect.forEach(input.entryPoints, (entryPoint) => startInstance(context, entryPoint), {
      concurrency: "unbounded"
    })
    const url = yield* serveRouter(
      instances.map((instance) => ({ entryPoint: instance.entryPoint.address, url: instance.url }))
    )

    const resync = Effect.suspend(() => {
      const mode = options.onRevert ?? "reset"
      const work = mode === "reset"
        ? Effect.forEach(instances, (instance) => call(instance.url(), "debug_bundler_clearState"), {
          concurrency: "unbounded",
          discard: true
        })
        : Effect.forEach(instances, (instance) => instance.restart, { concurrency: "unbounded", discard: true })
      return work.pipe(
        Effect.mapError((cause) =>
          new DevnetError.DevnetError({
            module: "Alto",
            method: "resync",
            chain: chain.name,
            reason: new DevnetError.BundlerResyncFailed({ kind: "alto", mode, detail: cause.message, cause })
          })
        )
      )
    })

    // A revert resyncs only a bundler a test used, and only before its next use (see `resyncGate`).
    const gate = yield* makeResyncGate(resync)
    const inner = http(url, { retryCount: 0 })({ retryCount: 0 })
    const transport = custom({
      request: async (args) => {
        await Effect.runPromise(gate.ready)
        gate.touch()
        return inner.request(args)
      }
    })

    const flushOne = Effect.fnUntraced(function*(instance: Instance) {
      const pending =
        (yield* call(instance.url(), "debug_bundler_dumpMempool", [instance.entryPoint.address])) as ReadonlyArray<
          Record<string, unknown>
        >
      if (pending.length === 0) return
      gate.touch()
      yield* call(instance.url(), "debug_bundler_sendBundleNow").pipe(
        Effect.timeoutOrElse({
          duration: receiptTimeout,
          orElse: () => Effect.fail(failed("flush", "sendBundleNow did not return within 10 seconds"))
        })
      )
      const automine = yield* chain.use((client) => client.request({ method: "anvil_getAutomine" as never }))
      if (automine !== true) yield* chain.mine()
      yield* Effect.forEach(pending, (op) => {
        const hash = getUserOperationHash({
          chainId: chain.chainId,
          entryPointAddress: instance.entryPoint.address,
          entryPointVersion: instance.entryPoint.version,
          userOperation: formatUserOperation(op as never) as never
        })
        return call(instance.url(), "eth_getUserOperationReceipt", [hash]).pipe(
          Effect.repeat({ until: (receipt) => receipt !== null, schedule: Schedule.spaced(receiptInterval) }),
          Effect.timeoutOrElse({
            duration: receiptTimeout,
            orElse: () => Effect.fail(failed("flush", `no receipt for ${hash} within 10 seconds of sendBundleNow`))
          })
        )
      }, { discard: true })
    })

    // An empty flush changes nothing in the bundler, so only one that bundles counts as a use.
    const flush = Effect.andThen(
      gate.ready,
      Effect.forEach(instances, flushOne, { concurrency: "unbounded", discard: true })
    )

    const participant: Isolation.Participant = {
      identifier: `bundler/${chain.name}`,
      kind: "bundler",
      chains: [chain.name],
      snapshot: Effect.void,
      revert: () => gate.revert
    }

    return {
      transport,
      entryPoints: input.entryPoints,
      flush,
      resync: gate.ready,
      url,
      participant
    } satisfies Bundler.Started
  })
