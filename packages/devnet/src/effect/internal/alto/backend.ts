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
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import * as Fs from "node:fs"
import * as Os from "node:os"
import * as Path from "node:path"
import { pathToFileURL } from "node:url"
import { http, keccak256, parseEther, toHex } from "viem"
import { getUserOperationHash } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import * as Alto from "../../Alto.ts"
import type * as Bundler from "../../Bundler.ts"
import type * as Chain from "../../Chain.ts"
import * as DevnetError from "../../DevnetError.ts"
import type * as Isolation from "../../Isolation.ts"
import * as Logs from "../../Logs.ts"
import * as Readiness from "../../Readiness.ts"
import * as Sidecar from "../../Sidecar.ts"
import { backendErrors } from "../bundler/backendErrors.ts"
import { fromRpc } from "../bundler/codec.ts"
import { makeResyncGate } from "../bundler/resyncGate.ts"
import { ownClientHeaders, serveRouter } from "../bundler/router.ts"
import * as jsonRpc from "../jsonRpc.ts"
import { type AltoInstall, preflight } from "./preflight.ts"

const { failed, unsupported } = backendErrors("Alto")

const call = (url: string, method: string, params: ReadonlyArray<unknown> = []) =>
  jsonRpc.call(url, method, params, (description, cause) => failed(method, description, cause))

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
  /** Every run's lines, across restarts. */
  readonly logs: Logs.Logs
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
  const logs = yield* Logs.make({ source: `alto-${entryPoint.version}`, chain: chain.name })
  const run = Effect.fnUntraced(function*(port: number | "discover") {
    yield* writeConfig(port === "discover" ? 0 : port)
    const scope = yield* Scope.make()
    const handle = yield* context.sidecar.run(spec(port)).pipe(
      Scope.provide(scope),
      Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause)))
    )
    yield* Stream.runForEach(handle.logs.lines, (line) => Logs.append(logs, line.line, { stream: line.stream })).pipe(
      Effect.forkIn(scope)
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
    logs,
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

    // A revert resyncs only a bundler a test used, and only before its next use (see `resyncGate`), whoever uses it:
    // the router passes every request through the gate.
    const gate = yield* makeResyncGate(resync)

    const dumpOf = (instance: Instance) =>
      Effect.map(
        call(instance.url(), "debug_bundler_dumpMempool", [instance.entryPoint.address]),
        (pending) => pending as ReadonlyArray<Record<string, unknown>>
      )

    // Whether Alto bundled anything: under auto bundling it may have bundled the queue itself since the last dump.
    const bundleNow = (instance: Instance) =>
      jsonRpc.call(instance.url(), "debug_bundler_sendBundleNow", [], (description, cause) => ({ description, cause }))
        .pipe(
          Effect.as(true),
          Effect.catch(({ cause, description }) =>
            description === "no userOps in mempool"
              ? Effect.succeed(false)
              : Effect.fail(failed("debug_bundler_sendBundleNow", description, cause))
          ),
          Effect.timeoutOrElse({
            duration: receiptTimeout,
            orElse: () => Effect.fail(failed("flush", "sendBundleNow did not return within 10 seconds"))
          })
        )

    // A receipt, or a failure as soon as Alto says it dropped the operation, instead of waiting out the timeout.
    const receiptOf = Effect.fnUntraced(function*(instance: Instance, hash: string) {
      const receipt = yield* call(instance.url(), "eth_getUserOperationReceipt", [hash])
      if (receipt !== null) return receipt
      const { status } = (yield* call(instance.url(), "pimlico_getUserOperationStatus", [hash])) as {
        readonly status: string
      }
      if (status === "rejected" || status === "failed") {
        return yield* failed("flush", `alto dropped ${hash} (status "${status}"); its log on the devnet says why`)
      }
      return null
    })

    const flushOne = Effect.fnUntraced(function*(instance: Instance) {
      const seen = new Set<string>()
      const hashOf = (op: Record<string, unknown>) =>
        getUserOperationHash({
          chainId: chain.chainId,
          entryPointAddress: instance.entryPoint.address,
          entryPointVersion: instance.entryPoint.version,
          userOperation: fromRpc(op as never) as never
        })
      // Alto puts one operation per sender in a bundle, so one account's operations on several nonce keys take one
      // sendBundleNow each: bundle until the queue is empty or Alto finds nothing left to bundle.
      while (true) {
        const pending = yield* dumpOf(instance)
        if (pending.length === 0) break
        for (const op of pending) seen.add(hashOf(op))
        gate.touch()
        if (!(yield* bundleNow(instance))) break
        const automine = yield* chain.use((client) => client.request({ method: "anvil_getAutomine" as never }))
        if (automine !== true) yield* chain.mine()
      }
      yield* Effect.forEach(seen, (hash) =>
        receiptOf(instance, hash).pipe(
          Effect.repeat({ until: (receipt) => receipt !== null, schedule: Schedule.spaced(receiptInterval) }),
          Effect.timeoutOrElse({
            duration: receiptTimeout,
            orElse: () => Effect.fail(failed("flush", `no receipt for ${hash} within 10 seconds of sendBundleNow`))
          })
        ), { discard: true })
    })

    // One flush at a time: two at once would race for the same queue, and the loser would find it empty. An empty
    // flush changes nothing in the bundler, so only one that bundles counts as a use.
    const flushLock = yield* Semaphore.make(1)
    const flush = flushLock.withPermit(Effect.andThen(
      gate.ready,
      Effect.forEach(instances, flushOne, { concurrency: "unbounded", discard: true })
    ))

    // A client of the user's has its operation bundled when it waits for the receipt, unless a test set bundling to
    // manual on purpose: then every client's operations wait for `flush`, as on the dev bundler, until a revert takes
    // the setting back with the rest of the test.
    let held = false
    const url = yield* serveRouter(
      instances.map((instance) => ({ entryPoint: instance.entryPoint.address, url: instance.url })),
      gate,
      {
        flushOnReceipt: Effect.suspend(() => held ? Effect.void : flush),
        onBundlingMode: (mode) => {
          held = mode === "manual"
        }
      }
    )

    const participant: Isolation.Participant = {
      identifier: `bundler/${chain.name}`,
      kind: "bundler",
      chains: [chain.name],
      snapshot: Effect.void,
      revert: () =>
        Effect.andThen(
          Effect.sync(() => {
            held = false
          }),
          gate.revert
        )
    }

    return {
      transport: http(url, { retryCount: 0, fetchOptions: { headers: ownClientHeaders } }),
      entryPoints: input.entryPoints,
      flush,
      resync: gate.ready,
      url,
      logs: Stream.mergeAll(instances.map((instance) => instance.logs.lines), { concurrency: "unbounded" }),
      participant
    } satisfies Bundler.Started
  })
