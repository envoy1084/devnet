/**
 * The dev bundler: an ERC-4337 bundler for tests, in the same process as the devnet.
 *
 * It keeps no copy of the chain (receipts, nonces and lookups are read from the node on every request), has no clock
 * of its own (time checks use the chain's pending block), never polls and never retries. Its only state, the
 * mempool, is an isolation participant, so a revert restores it with the chains. It serves EntryPoints v0.6–v0.9,
 * estimates gas, validates with the EntryPoint (`entrypoint`), with ERC-7562's rules too (`full`) or not at all
 * (`off`), and bundles each operation at once (`immediate`, the default), as they arrive (`auto`) or on `flush`
 * (`manual`).
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import { type Address, type Client, createClient, type Hash, type Hex, http, type Transport } from "viem"
import { formatUserOperationRequest, type RpcUserOperation, type UserOperation } from "viem/account-abstraction"

import { devnetTransport } from "../viem/transport.ts"
import type * as Chain from "./Chain.ts"
import * as DevnetError from "./DevnetError.ts"
import { engineConfig } from "./internal/bundler/config.ts"
import * as Engine from "./internal/bundler/engine.ts"
import { type BundlerRpcError, toDevnetError } from "./internal/bundler/errors.ts"
import { answer, toJson, transportOf } from "./internal/bundler/rpc.ts"
import { jsonRpcApp, listen } from "./internal/httpListen.ts"
import type * as Isolation from "./Isolation.ts"

/**
 * An EntryPoint version.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type EntryPointVersion = "0.6" | "0.7" | "0.8" | "0.9"

/**
 * When the bundler bundles: each operation at once (`immediate`), as they arrive (`auto`), or on `flush` (`manual`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Bundling = "immediate" | "auto" | "manual"

/**
 * How much the bundler validates: with the EntryPoint (`entrypoint`), not at all (`off`), or with the EntryPoint and
 * ERC-7562's rules on a traced validation (`full`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Validation = "entrypoint" | "off" | "full"

/**
 * An ERC-7562 rule the dev bundler reports a violation of.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type RuleId =
  | "OP-011"
  | "OP-012"
  | "OP-013"
  | "OP-020"
  | "OP-031"
  | "OP-041"
  | "OP-054"
  | "OP-061"
  | "OP-062"
  | "OP-080"
  | "STO-022"
  | "STO-031"
  | "STO-032"
  | "STO-033"
  | "EREP-040"
  | "EREP-050"
  | "AUTH-030"

/**
 * The entity whose validation broke a rule.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ViolationEntity = "account" | "factory" | "paymaster" | "aggregator"

/**
 * A broken ERC-7562 rule: the ERC-7769 code the bundler answers with (`-32502`, or `-32505` when staking the entity
 * would allow it) and its message, naming the rule.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Violation {
  readonly rule: RuleId
  readonly entity: ViolationEntity
  readonly code: number
  readonly message: string
  readonly detail: {
    readonly opcode?: string | undefined
    readonly address?: Address | undefined
    readonly slot?: Hex | undefined
    readonly access?: "read" | "write" | undefined
  }
}

/**
 * What full validation found for a user operation, without admitting it: the violations, each entity's stake, the
 * validity window, and the trace's size.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ValidationReport {
  readonly ok: boolean
  readonly violations: ReadonlyArray<Violation>
  readonly entities: ReadonlyArray<{
    readonly role: ViolationEntity
    readonly address: Address
    readonly staked: boolean
    readonly stake: bigint
    readonly unstakeDelaySec: bigint
  }>
  readonly validAfter: bigint
  readonly validUntil: bigint
  readonly trace: { readonly collector: "js" | "struct"; readonly steps: number; readonly bytes: number }
}

/**
 * ERC-7562's reputation and mempool constants (`SAME_SENDER_MEMPOOL_COUNT` is `sameSenderMempoolCount`, and so on).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ReputationLimits {
  readonly sameSenderMempoolCount: number
  readonly sameUnstakedEntityMempoolCount: number
  readonly throttledEntityMempoolCount: number
  readonly throttledEntityLiveBlocks: number
  readonly throttledEntityBundleCount: number
  readonly minInclusionRateDenominator: number
  readonly throttlingSlack: number
  readonly banSlack: number
  readonly banOpsSeenPenalty: number
  readonly maxOpsAllowedUnstakedEntity: number
}

/**
 * An entity's ERC-7562 reputation with one EntryPoint, decayed to the chain's current time.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ReputationEntry {
  readonly address: Address
  readonly opsSeen: number
  readonly opsIncluded: number
  readonly status: "ok" | "throttled" | "banned"
}

/**
 * The options of a dev bundler.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Options {
  /** The chain: a devnet chain's handle, or any anvil's URL. */
  readonly rpc: Chain.Handle<string, any> | { readonly url: string }
  /** The EntryPoints to serve; `"detect"` (the default) serves every version with code on the chain. */
  readonly entryPoints?: ReadonlyArray<EntryPointVersion> | "detect" | undefined
  readonly bundling?: Bundling | undefined
  readonly validation?: Validation | undefined
  /** How `full` validation runs; ignored by the other modes, except by `validate`, which always runs it. */
  readonly compliance?: {
    /** The tracer: anvil's JS engine (`js`, the default) or the struct logger (`struct`, slower and larger). */
    readonly collector?: "js" | "struct" | undefined
    /** The least stake, in wei, that counts as staked (1 ether by default). */
    readonly minStake?: bigint | undefined
    /** The least unstake delay, in seconds, that counts as staked (86,400 by default). */
    readonly minUnstakeDelay?: number | undefined
    /**
     * The precompiles validation may call: `"chain"` (the default) takes those the chain's `eth_config` lists among
     * 0x01–0x11 and P256VERIFY (0x100).
     */
    readonly precompiles?: "chain" | ReadonlyArray<Address> | undefined
    /** Whether `full` mode tracks ERC-7562 reputation (`true` by default); without it, every entity stays `ok`. */
    readonly reputation?: boolean | undefined
    /** ERC-7562's reputation and mempool constants, each defaulting to the ERC's value. */
    readonly limits?: Partial<ReputationLimits> | undefined
  } | undefined
  /** Executors per EntryPoint version (1 by default): bundles of one version are sent by one executor at a time. */
  readonly executors?: number | undefined
  /** At most this many ops per bundle in `auto` and `manual` modes (16 by default). */
  readonly maxBundleSize?: number | undefined
  readonly mempool?: {
    /** Queued ops per sender (4 by default, ERC-7562's limit for an unstaked sender). */
    readonly maxPerSender?: number | undefined
    /** How much a replacement must raise both fees, in percent (10 by default). */
    readonly replacementBumpPercent?: number | undefined
  } | undefined
  readonly gas?: {
    /** Added to measured gas limits: 0.1 (10 %) by default. */
    readonly margin?: number | undefined
    /** The binary search's bound (20 by default). */
    readonly maxIterations?: number | undefined
  } | undefined
  /** The priority fee `pimlico_getUserOperationGasPrice` suggests (1,000,000 wei by default). */
  readonly fees?: { readonly priorityFee?: bigint | undefined } | undefined
  /**
   * The HTTP server: `127.0.0.1` on a free port by default (its address is `url`); `false` serves no HTTP, only the
   * in-process `transport`.
   */
  readonly http?: false | { readonly port?: number | undefined; readonly host?: string | undefined } | undefined
}

/**
 * A running dev bundler.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Service {
  /** The HTTP JSON-RPC endpoint (`POST /`, and `GET /health`); `undefined` with `http: false`. */
  readonly url: string | undefined
  readonly chainId: number
  readonly entryPoints: ReadonlyArray<{ readonly version: EntryPointVersion; readonly address: Address }>
  /** A JSON-RPC request, in process; bundler errors are `UserOperationFailed` with the ERC-7769 code. */
  readonly request: (
    request: { readonly method: string; readonly params?: ReadonlyArray<unknown> | undefined }
  ) => Effect.Effect<unknown, DevnetError.DevnetError>
  /** A JSON-RPC body (one request or a batch) answered as JSON-RPC: what an HTTP server serves. */
  readonly answer: (body: unknown) => Effect.Effect<unknown>
  /** A viem transport over `request`: no HTTP hop, no retries. */
  readonly transport: Transport
  /** Bundles every eligible queued op now; the bundle transaction hashes (none when nothing was eligible). */
  readonly flush: Effect.Effect<ReadonlyArray<Hash>, DevnetError.DevnetError>
  readonly setBundling: (mode: Bundling) => Effect.Effect<void>
  /** The queued ops in arrival order, in RPC form, for one EntryPoint or all. */
  readonly dumpMempool: (
    entryPoint?: Address | undefined
  ) => Effect.Effect<ReadonlyArray<RpcUserOperation>, DevnetError.DevnetError>
  /** Runs full validation on `userOperation` without admitting it; an EntryPoint refusal fails, rules do not. */
  readonly validate: (
    userOperation: UserOperation,
    options: { readonly entryPoint: Address }
  ) => Effect.Effect<ValidationReport, DevnetError.DevnetError>
  /** ERC-7562 reputation, per EntryPoint: tracked in `full` mode, restored with the chains on a revert. */
  readonly reputation: {
    readonly dump: (entryPoint: Address) => Effect.Effect<ReadonlyArray<ReputationEntry>, DevnetError.DevnetError>
    /** Replaces the counters of the entities listed; their status follows from them. */
    readonly set: (
      entries: ReadonlyArray<Pick<ReputationEntry, "address" | "opsSeen" | "opsIncluded">>,
      entryPoint: Address
    ) => Effect.Effect<void, DevnetError.DevnetError>
    readonly clear: Effect.Effect<void>
  }
  /** Empties the mempool and forgets every op's status; reputation stays. */
  readonly clear: Effect.Effect<void>
  /** Snapshots and restores the mempool with the chains; register it with the devnet's isolation registry. */
  readonly participant: Isolation.Participant
}

/**
 * The dev bundler service.
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export class DevBundler extends Context.Service<DevBundler, Service>()("devnet/effect/DevBundler") {}

// debug_bundler_dumpReputation's numeric statuses, as eth-infinitism's bundler answers.
const statuses: ReadonlyArray<ReputationEntry["status"]> = ["ok", "throttled", "banned"]

/**
 * Starts a dev bundler on a chain.
 *
 * **Details**
 *
 * Executors (keys derived per EntryPoint version) are funded without transactions when it starts and topped up before
 * each bundle. Bundles are sent synchronously, so an `eth_sendUserOperation` in `immediate` mode returns once its
 * receipt exists. The bundler stops with the scope.
 *
 * **Example** (A dev bundler for a devnet chain)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { createBundlerClient } from "viem/account-abstraction"
 * import { DevBundler, Devnet } from "devnet/effect"
 *
 * const program = Effect.gen(function*() {
 *   const l1 = yield* Devnet.chain(Local, "l1")
 *   const bundler = yield* DevBundler.make({ rpc: l1 })
 *   const client = createBundlerClient({ client: l1.client, transport: bundler.transport })
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make: (options: Options) => Effect.Effect<Service, DevnetError.DevnetError, Scope.Scope> = Effect.fn(
  "DevBundler.make"
)(function*(options) {
  // The chain's transport without traceOnFailure: simulations revert on purpose, and tracing each would double them.
  const client: Client = "url" in options.rpc
    ? createClient({ transport: http(options.rpc.url, { retryCount: 0 }) })
    : createClient({ chain: options.rpc.chain, transport: devnetTransport(options.rpc.transport) })
  const config = yield* engineConfig(client, options).pipe(Effect.mapError((error) => toDevnetError(error, "make")))
  if (config.bundling === "immediate" && !config.mines) {
    return yield* new DevnetError.DevnetError({
      module: "DevBundler",
      method: "make",
      reason: new DevnetError.Unsupported({
        capability: "immediate bundling on a chain that does not mine (manual mining)",
        engine: "dev bundler; use bundling \"manual\" and mine yourself"
      })
    })
  }
  const engine = yield* Engine.make(config).pipe(Effect.mapError((error) => toDevnetError(error, "make")))
  const request = (call: { readonly method: string; readonly params?: ReadonlyArray<unknown> | undefined }) =>
    engine.handle(call.method, call.params ?? []).pipe(
      Effect.map(toJson),
      Effect.mapError((error: BundlerRpcError) => toDevnetError(error, call.method))
    )
  const respond = (body: unknown) => answer(engine.handle, body)
  const transport = transportOf(engine.handle)
  const listening = options.http === false
    ? undefined
    : { port: options.http?.port ?? 0, host: options.http?.host ?? "127.0.0.1" }
  const url = listening === undefined ? undefined : yield* listen(jsonRpcApp(respond), listening).pipe(
    Effect.mapError((cause) =>
      new DevnetError.DevnetError({
        module: "DevBundler",
        method: "make",
        reason: new DevnetError.PortUnavailable({ ...listening, cause })
      })
    )
  )
  return {
    url,
    chainId: config.chainId,
    entryPoints: config.entryPoints.map((entryPoint) => ({ version: entryPoint.version, address: entryPoint.address })),
    request,
    answer: respond,
    transport,
    flush: engine.flush.pipe(Effect.mapError((error) => toDevnetError(error, "flush"))),
    setBundling: engine.setBundling,
    dumpMempool: (entryPoint) =>
      engine.dumpMempool(entryPoint).pipe(
        Effect.map((ops) => ops as ReadonlyArray<RpcUserOperation>),
        Effect.mapError((error) => toDevnetError(error, "dumpMempool"))
      ),
    validate: (userOperation, validateOptions) =>
      engine.validate(formatUserOperationRequest(userOperation), validateOptions.entryPoint).pipe(
        Effect.mapError((error) => toDevnetError(error, "validate"))
      ),
    reputation: {
      dump: (entryPoint) =>
        Effect.map(
          request({ method: "debug_bundler_dumpReputation", params: [entryPoint] }),
          (entries) =>
            (entries as ReadonlyArray<
              {
                readonly address: Address
                readonly opsSeen: Hex
                readonly opsIncluded: Hex
                readonly status: Hex
              }
            >)
              .map((entry) => ({
                address: entry.address,
                opsSeen: Number(entry.opsSeen),
                opsIncluded: Number(entry.opsIncluded),
                status: statuses[Number(entry.status)]!
              }))
        ),
      set: (entries, entryPoint) =>
        Effect.asVoid(request({ method: "debug_bundler_setReputation", params: [entries, entryPoint] })),
      clear: Effect.ignore(request({ method: "debug_bundler_clearReputation" }))
    },
    clear: engine.clear,
    participant: engine.participant
  } satisfies Service
})

/**
 * Runs full validation (the EntryPoint, then ERC-7562's rules on the traced validation) on a user operation without
 * admitting it, whatever the bundler's `validation` mode.
 *
 * **Details**
 *
 * The EntryPoint refusing the operation (an `AAxx` reason) fails with `UserOperationFailed`; broken rules do not
 * fail: they are the report's `violations`, in the order validation ran, each with the code and message
 * `eth_sendUserOperation` answers with in `full` mode.
 *
 * **Example** (Checking an account's validation)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { entryPoint07Address } from "viem/account-abstraction"
 * import { DevBundler } from "devnet/effect"
 *
 * const program = Effect.gen(function*() {
 *   const bundler = yield* DevBundler.make({ rpc: l1 })
 *   const report = yield* DevBundler.validate(bundler, userOperation, { entryPoint: entryPoint07Address })
 *   for (const violation of report.violations) console.log(violation.rule, violation.message)
 * })
 * ```
 *
 * @stability unstable
 * @category validation
 * @since 0.0.1
 */
export const validate: {
  (
    userOperation: UserOperation,
    options: { readonly entryPoint: Address }
  ): (bundler: Service) => Effect.Effect<ValidationReport, DevnetError.DevnetError>
  (
    bundler: Service,
    userOperation: UserOperation,
    options: { readonly entryPoint: Address }
  ): Effect.Effect<ValidationReport, DevnetError.DevnetError>
} = dual(
  3,
  (bundler: Service, userOperation: UserOperation, options: { readonly entryPoint: Address }) =>
    bundler.validate(userOperation, options)
)

/**
 * The settings eth-infinitism's bundler-spec-tests expect: full validation, bundles only on
 * `debug_bundler_sendBundleNow`, and staking as the suite stakes (1 ether, an unstake delay of 2 seconds).
 *
 * **Example** (The dev bundler under the spec tests)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { DevBundler } from "devnet/effect"
 *
 * const program = Effect.gen(function*() {
 *   const bundler = yield* DevBundler.make({ rpc: l1, ...DevBundler.specTestProfile })
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const specTestProfile: Pick<Options, "validation" | "bundling" | "compliance"> = {
  validation: "full",
  bundling: "manual",
  compliance: { minStake: BigInt(10) ** BigInt(18), minUnstakeDelay: 2 }
}

/**
 * A layer of the dev bundler service.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layer = (options: Options): Layer.Layer<DevBundler, DevnetError.DevnetError> =>
  Layer.effect(DevBundler, make(options))

// JSON-RPC over HTTP: POST a request or a batch; GET answers 200 for health checks.
/**
 * The bundler's JSON-RPC routes for an `HttpRouter`: `POST <path>` and `GET <path>/health`, to serve it next to other
 * routes on one server.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const routes = (
  bundler: Service,
  options?: { readonly path?: string | undefined }
): Layer.Layer<never, never, HttpRouter.HttpRouter> => {
  const path = (options?.path ?? "/") as HttpRouter.PathInput
  const health = `${path === "/" ? "" : path}/health` as HttpRouter.PathInput
  return Layer.mergeAll(
    HttpRouter.add("POST", path, jsonRpcApp(bundler.answer)),
    HttpRouter.add("GET", health, HttpServerResponse.text("ok"))
  )
}
