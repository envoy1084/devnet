/**
 * The Rundler bundler backend: one Rundler per EntryPoint (its debug "bundle now" works with one builder only), in
 * manual bundling mode, behind one router URL; their flush, and a restart after a revert.
 *
 * @since 0.0.1
 */
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schedule from "effect/Schedule"
import * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import { http, keccak256, parseEther, toHex } from "viem"
import { privateKeyToAccount } from "viem/accounts"

import * as Binary from "../../Binary.ts"
import type * as Bundler from "../../Bundler.ts"
import type * as Chain from "../../Chain.ts"
import * as DevnetError from "../../DevnetError.ts"
import * as Docker from "../../Docker.ts"
import type * as Isolation from "../../Isolation.ts"
import * as Readiness from "../../Readiness.ts"
import * as Rundler from "../../Rundler.ts"
import * as Sidecar from "../../Sidecar.ts"
import { backendErrors } from "../bundler/backendErrors.ts"
import { makeResyncGate } from "../bundler/resyncGate.ts"
import { ownClientHeaders, serveRouter } from "../bundler/router.ts"
import * as Images from "../docker/images.ts"
import { parseReference } from "../docker/reference.ts"
import * as jsonRpc from "../jsonRpc.ts"

const { failed, unsupported } = backendErrors("Rundler")

const call = (url: string, method: string, params: ReadonlyArray<unknown> = []) =>
  jsonRpc.call(url, method, params, (description, cause) => failed(method, description, cause))

// Rundler's pool keeps 64 blocks of history; on a shorter chain it walks past genesis and never syncs.
const minimumHead = 100

// Two refusals of Rundler 0.11 whose messages do not say that Rundler, not the operation, is the cause.
const explainRundler = (message: string): string | undefined => {
  if (message.includes("account uses banned opcode: CREATE2")) {
    return "devnet: Rundler 0.11 refuses a CREATE2 that a factory behind the operation's factory makes (ZeroDev's " +
      "FactoryStaker for Kernel); use rundler({ safeMode: false }), Alto or the dev bundler"
  }
  if (/expired or has an invalid time range/i.test(message)) {
    return "devnet: Rundler checks validity windows against the wall clock, not the chain's time; use Alto " +
      "(timeSource \"chain\") or the dev bundler for tests that move the devnet clock"
  }
  return undefined
}

const bundleTimeout = Duration.seconds(10)

type EntryPoint = Bundler.BackendInput["entryPoints"][number]

interface Instance {
  readonly entryPoint: EntryPoint
  readonly url: () => string
  readonly restart: Effect.Effect<void, DevnetError.DevnetError>
}

interface InstanceContext {
  readonly sidecar: Sidecar.Sidecar["Service"]
  /** The binary to run, or none to run the image in a container. */
  readonly binary: Binary.Resolved | undefined
  readonly chain: Chain.Handle<string, any>
  /** The chain's URL as Rundler reaches it: from a container, through the host address. */
  readonly nodeUrl: string
  readonly options: Rundler.Options
}

// Inside a container the ports are fixed; the published host ports are free ones.
const containerPorts = { rpc: 3000, metrics: 8080 } as const

const startInstance = Effect.fnUntraced(function*(context: InstanceContext, entryPoint: EntryPoint) {
  const { chain, options } = context
  const signer = keccak256(toHex(`devnet/aa/rundler/${chain.name}/${entryPoint.version}/signer`))
  yield* chain.setBalance({ address: privateKeyToAccount(signer).address, value: parseEther("1000") })
  const inContainer = context.binary === undefined
  const reference = parseReference(Images.rundler)
  const spec = (ports: { readonly rpc: number | "allocate"; readonly metrics: number | "allocate" }): Sidecar.Spec => ({
    name: `rundler-${entryPoint.version}`,
    chain: chain.name,
    image: inContainer ? { name: reference.name, tag: `${reference.tag}@${reference.digest}` } : undefined,
    command: {
      binary: context.binary ?? "",
      args: (allocated) =>
        Rundler.args({
          nodeUrl: context.nodeUrl,
          entryPoints: [`v${entryPoint.version}`],
          rpcPort: allocated["rpc"]!,
          metricsPort: allocated["metrics"]!,
          host: inContainer ? "0.0.0.0" : undefined,
          options
        }),
      env: Rundler.env({ chainId: chain.chainId, signerKeys: [Redacted.make(signer)], options })
    },
    ports: { rpc: ports.rpc, metrics: ports.metrics },
    endpoints: (allocated, host) => ({ rpc: `http://${host}:${allocated["rpc"]}` }),
    readiness: Readiness.http({ endpoint: "rpc", path: "/health" }),
    cost: 0.5
  })
  const run = Effect.fnUntraced(function*(ports: Parameters<typeof spec>[0]) {
    const scope = yield* Scope.make()
    const handle = yield* context.sidecar.run(spec(ports)).pipe(
      Scope.provide(scope),
      Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause)))
    )
    yield* call(handle.endpoints["rpc"]!, "debug_bundler_setBundlingMode", ["manual"])
    return { scope, handle }
  })
  let running = yield* run(inContainer ? containerPorts : { rpc: "allocate", metrics: "allocate" })
  yield* Effect.addFinalizer(() => Effect.suspend(() => Scope.close(running.scope, Exit.void)))
  // A restart reuses the ports, so the router's URL stays; a container publishes new host ports, read again.
  const ports = inContainer
    ? containerPorts
    : { rpc: running.handle.ports["rpc"]!, metrics: running.handle.ports["metrics"]! }
  const url = () => running.handle.endpoints["rpc"]!
  const chainId = Number(yield* call(url(), "eth_chainId"))
  if (chainId !== chain.chainId) return yield* failed("start", `serves chain ${chainId}, not ${chain.chainId}`)
  const instance: Instance = {
    entryPoint,
    url,
    restart: Effect.gen(function*() {
      yield* Scope.close(running.scope, Exit.void)
      running = yield* run(ports)
    })
  }
  return instance
})

/**
 * Starts Rundler for one chain: an instance per EntryPoint, behind a router at the bundler's URL.
 *
 * @internal
 */
export const start = (
  input: Bundler.BackendInput
): Effect.Effect<Bundler.Started, DevnetError.DevnetError, Scope.Scope> =>
  Effect.gen(function*() {
    const options = (input.options ?? {}) as Rundler.Options
    const { chain } = input
    const sidecar = yield* Effect.serviceOption(Sidecar.Sidecar)
    const binaries = yield* Effect.serviceOption(Binary.Binary)
    const docker = yield* Effect.serviceOption(Docker.Docker)
    const inContainer = options.runtime === "docker"
    if (Option.isNone(sidecar) || (!inContainer && Option.isNone(binaries))) {
      return yield* unsupported(
        "bundler:rundler",
        "a devnet without the Sidecar and Binary services; provide Sidecar.layerProcess"
      )
    }
    if (inContainer && Option.isNone(docker)) {
      return yield* unsupported(
        "bundler:rundler",
        "runtime docker without the Docker service; provide Docker.layer() and Container.layerSidecar()"
      )
    }
    if (chain.family === "tempo" || chain.family === "monad") {
      return yield* unsupported("bundler:rundler", `${chain.family} chains in this release`)
    }
    const binary = inContainer ? undefined : yield* Option.getOrThrow(binaries).resolve(Binary.rundler, {
      explicit: options.binary?.path,
      // Choosing Rundler is the opt-in to its pinned, checksummed download.
      allowDownload: true
    })
    const nodeUrl = Option.isSome(docker) && inContainer
      ? yield* Docker.fromContainers(chain.rpcUrl).pipe(Effect.provideService(Docker.Docker, docker.value))
      : chain.rpcUrl
    const head: bigint = yield* chain.use((client) => client.getBlockNumber() as Promise<bigint>)
    if (head < BigInt(minimumHead)) yield* chain.mine({ blocks: minimumHead - Number(head) })

    const context: InstanceContext = { sidecar: sidecar.value, binary, chain, nodeUrl, options }
    const instances = yield* Effect.forEach(input.entryPoints, (entryPoint) => startInstance(context, entryPoint), {
      concurrency: "unbounded"
    })
    const resync = Effect.suspend(() => {
      const mode = options.onRevert ?? "restart"
      const work = mode === "clear"
        ? Effect.forEach(instances, (instance) => call(instance.url(), "debug_bundler_clearState"), {
          concurrency: "unbounded",
          discard: true
        })
        : Effect.forEach(instances, (instance) => instance.restart, { concurrency: "unbounded", discard: true })
      return work.pipe(
        Effect.mapError((cause) =>
          new DevnetError.DevnetError({
            module: "Rundler",
            method: "resync",
            chain: chain.name,
            reason: new DevnetError.BundlerResyncFailed({
              kind: "rundler",
              mode: mode === "clear" ? "reset" : "restart",
              detail: cause.message,
              cause
            })
          })
        )
      )
    })

    // `sendBundleNow` returns once the bundle is mined; on a chain that does not mine by itself, mine it once the
    // bundle is in the pool. An empty pool is skipped: Rundler would retry for seconds and return nothing.
    // A revert resyncs only a bundler a test used, and only before its next use (see `resyncGate`), whoever uses it:
    // the router passes every request through the gate.
    const gate = yield* makeResyncGate(resync)

    const flushOne = Effect.fnUntraced(function*(instance: Instance) {
      const pending =
        (yield* call(instance.url(), "debug_bundler_dumpMempool", [instance.entryPoint.address])) as ReadonlyArray<
          unknown
        >
      if (pending.length === 0) return
      gate.touch()
      const automine = yield* chain.use((client) => client.request({ method: "anvil_getAutomine" as never }))
      const bundling = yield* Effect.forkChild(call(instance.url(), "debug_bundler_sendBundleNow"))
      if (automine !== true) {
        yield* chain.use((client) => client.request({ method: "txpool_status" as never })).pipe(
          Effect.repeat({
            until: (status) => Number((status as { readonly pending: string }).pending) > 0,
            schedule: Schedule.spaced(Duration.millis(10))
          }),
          Effect.andThen(chain.mine())
        )
      }
      yield* Fiber.join(bundling).pipe(
        Effect.timeoutOrElse({
          duration: bundleTimeout,
          orElse: () => Effect.fail(failed("flush", "sendBundleNow did not return within 10 seconds"))
        })
      )
    })

    // An empty flush changes nothing in the bundler, so only one that bundles counts as a use. Flushes run one at a
    // time: users' clients polling for receipts can each trigger one.
    const flushLock = yield* Semaphore.make(1)
    const flush = flushLock.withPermit(Effect.andThen(
      gate.ready,
      Effect.forEach(instances, flushOne, { concurrency: "unbounded", discard: true })
    ))

    // A client of the user's has its operation bundled when it waits for the receipt, unless a test set bundling to
    // manual on purpose: then every client's operations wait for `flush` until a revert, as on Alto.
    let held = false
    const url = yield* serveRouter(
      instances.map((instance) => ({ entryPoint: instance.entryPoint.address, url: instance.url })),
      gate,
      {
        flushOnReceipt: Effect.suspend(() => held ? Effect.void : flush),
        onBundlingMode: (mode) => {
          held = mode === "manual"
        },
        explain: explainRundler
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
      participant
    } satisfies Bundler.Started
  })
