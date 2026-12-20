/**
 * Devnet layers for `@effect/vitest`: a worker attaches to its slot (or starts a devnet of its own), each test can
 * run isolated with an account of its own, and failing tests carry the devnet report.
 *
 * **Example** (A test file)
 *
 * ```ts
 * import { DevnetTest } from "devnet/vitest/effect"
 *
 * DevnetTest.layer(Local, { isolate: true })("vault", (it) => {
 *   it.effect("deposits", () =>
 *     Effect.gen(function*() {
 *       const l1 = yield* Devnet.chain(Local, "l1")
 *       const account = yield* DevnetTest.TestAccount
 *       yield* l1.send({ account, to: vault, value: 1n })
 *     }))
 * })
 * ```
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as NodeServices from "@effect/platform-node/NodeServices"
// @effect/vitest publishes one entry point; it has no per-module paths to import from.
// oxlint-disable-next-line effect/no-import-from-barrel-package
import { layer as vitestLayer, type Vitest } from "@effect/vitest"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as Path from "node:path"
import type { PrivateKeyAccount } from "viem/accounts"
import { inject } from "vitest"

import * as Accounts from "../effect/Accounts.ts"
import * as Devnet from "../effect/Devnet.ts"
import * as DevnetError from "../effect/DevnetError.ts"
import { AttachedIsolation } from "../effect/internal/attachedIsolation.ts"
import { buildReport, cursorOf, writeReportFile } from "../internal/testing/attachments.ts"
import { workerDevnet } from "../internal/testing/descriptor.ts"
import { slotIsolation, snapshotSlot } from "../internal/testing/slotHandle.ts"
import { effectBody, wrapTest } from "../internal/testing/wrapTest.ts"
import { nodePlatform } from "../promise/internal/platform.ts"

/**
 * The account of the current test: a fresh key funded on every chain, reverted with the test.
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export class TestAccount extends Context.Service<TestAccount, PrivateKeyAccount>()("devnet/vitest/TestAccount") {}

interface Attached {
  readonly session: string
  readonly control: { readonly url: string; readonly token: string; readonly slot: number } | undefined
  readonly logFile: string | undefined
  /** Where reports of timed-out tests are written. */
  readonly reportsDir: string
  leased: boolean
}

// Without devnet's global setup, reports go where the plugin would put them by default.
const defaultReportsDir = () => Path.resolve(".devnet", "vitest", "reports")

// What `attach` learned about each devnet handle it built: its slot's control channel, log file and reports folder.
const attached = new WeakMap<object, Attached>()
let accounts = 0

const register =
  (config: Devnet.Devnet.Any, info: Omit<Attached, "leased">) =>
  <A, E, R>(layer: Layer.Layer<A, E, R>): Layer.Layer<A, E, R> =>
    Layer.tap(layer, (context) =>
      Effect.sync(() => {
        attached.set(Context.get(context as Context.Context<never>, Devnet.tag(config) as never) as object, {
          ...info,
          leased: false
        })
      }))

const unsupported = (capability: string, engine: string) =>
  new DevnetError.DevnetError({
    module: "DevnetTest",
    method: "isolated",
    reason: new DevnetError.Unsupported({ capability, engine })
  })

/**
 * The worker's devnet: its slot's devnet when devnet's global setup runs (attached, nothing starts), otherwise a
 * devnet started in the worker.
 *
 * **Details**
 *
 * On a slot, `Snapshot.take`, `revert` and `reset` (and a chain handle's `snapshot` and `revert`) are done by the main
 * process, which owns the slot, so they cover every participant there (bundler mempools, paymaster policies, modules).
 * With the plugin's `attach` (a devnet `devnet up` runs), the worker snapshots the chains itself: what that
 * process's modules keep in memory is not reverted.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const attach = <const D extends Devnet.Devnet.Any>(
  config: D
): Layer.Layer<Devnet.Services<D>, DevnetError.DevnetError> =>
  Layer.unwrap(Effect.sync(() => {
    const found = workerDevnet(
      { descriptor: inject("devnet:descriptor"), attached: inject("devnet:attached") },
      process.env.VITEST_POOL_ID
    )
    if (Result.isFailure(found)) return Layer.effectContext(Effect.fail(found.failure))
    const source = found.success
    if (source === undefined) {
      return Devnet.layer(config).pipe(
        Layer.provide(nodePlatform as never),
        register(config, {
          session: crypto.randomUUID(),
          control: undefined,
          logFile: undefined,
          reportsDir: defaultReportsDir()
        })
      )
    }
    const { control } = source
    return Devnet.layerAttach(config, source.manifest).pipe(
      Layer.provide(NodeServices.layer),
      Layer.provide(
        Layer.succeed(
          AttachedIsolation,
          control === undefined ? { _tag: "Chains" } : slotIsolation(control, config.identifier)
        )
      ),
      register(config, { session: source.session, control, logFile: source.logFile, reportsDir: source.reportsDir })
    )
  })) as never

/**
 * A devnet of the file's own: started from the slot's baseline when devnet's global setup runs, otherwise from
 * scratch. Use it for a file that moves time far ahead or otherwise disturbs a shared devnet.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const file = <const D extends Devnet.Devnet.Any>(
  config: D
): Layer.Layer<Devnet.Services<D>, DevnetError.DevnetError> =>
  Layer.unwrap(Effect.sync(() => {
    const found = workerDevnet(
      { descriptor: inject("devnet:descriptor"), attached: inject("devnet:attached") },
      process.env.VITEST_POOL_ID
    )
    const source = Result.isSuccess(found) ? found.success : undefined
    const layer = source === undefined
      ? Layer.fresh(Devnet.layer(config))
      : Devnet.layerIsolated(config, source.manifest)
    return layer.pipe(
      Layer.provide(nodePlatform as never),
      register(config, {
        session: crypto.randomUUID(),
        control: undefined,
        logFile: undefined,
        reportsDir: source?.reportsDir ?? defaultReportsDir()
      })
    )
  })) as never

/**
 * One test's isolation, for `it.layer(DevnetTest.isolated(config), { buildPerTest: true })`: a snapshot of every chain
 * and participant before the test and a revert after it, with `TestAccount` funded in between. Two tests at once on
 * one devnet fail with `Unsupported`. `DevnetTest.layer(config, { isolate: true })` applies it to every test of a
 * block. With the plugin's `isolation: "none"`, nothing is reverted: each test still
 * gets a funded `TestAccount` of its own.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const isolated = <const D extends Devnet.Devnet.Any>(
  config: D,
  options?: { readonly fund?: { readonly native?: bigint | undefined; readonly feeToken?: bigint | undefined } }
): Layer.Layer<TestAccount, DevnetError.DevnetError, Devnet.Services<D>> =>
  Layer.effect(
    TestAccount,
    Effect.gen(function*() {
      const handle = yield* Devnet.tag(config)
      const info = attached.get(handle)
      if (info === undefined) {
        return yield* unsupported(
          "DevnetTest.isolated",
          "a devnet that DevnetTest.attach or DevnetTest.file did not build"
        )
      }
      if (info.leased) {
        return yield* unsupported("concurrent tests on one devnet", "a devnet whose tests run one at a time")
      }
      yield* Effect.acquireRelease(Effect.sync(() => (info.leased = true)), () =>
        Effect.sync(() => (info.leased = false)))
      // The plugin's `isolation: "none"` keeps what earlier tests wrote, as it does for `devnetTest`.
      const isolate = inject("devnet:tests")?.isolation !== "none"
      const control = info.control
      if (isolate && control === undefined) {
        const snapshot = yield* handle.snapshot
        // A test that reset the devnet dropped this snapshot: reset again, so the next test starts at the baseline.
        yield* Effect.addFinalizer(() =>
          handle.revert(snapshot).pipe(
            Effect.catchReason("DevnetError", "SnapshotNotFound", () =>
              handle.reset),
            Effect.orDie
          )
        )
      }
      if (isolate && control !== undefined) {
        // A test that resets the slot drops this snapshot too: reverting then resets again, to the baseline.
        const revert = yield* Effect.promise(() => snapshotSlot(control))
        yield* Effect.addFinalizer(() => Effect.promise(revert))
      }
      const fund = options?.fund
      return yield* Accounts.derive(config, `${info.session} > ${process.env.VITEST_POOL_ID ?? "0"} > ${accounts++}`, {
        fund: {
          ...(fund?.native === undefined ? {} : { ether: fund.native }),
          ...(fund?.feeToken === undefined ? {} : { feeToken: fund.feeToken })
        }
      })
    })
  ) as never

/**
 * What `annotateOnFailure` needs of Vitest's test context: the running test, its `annotate`, and its `signal`, which
 * Vitest aborts when the test times out.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AnnotationTarget {
  readonly task: {
    readonly id: string
    readonly name?: string | undefined
    readonly fullName?: string | undefined
    readonly file?: { readonly name: string } | undefined
  }
  readonly signal?: AbortSignal | undefined
  readonly annotate: (message: string, type?: string) => Promise<unknown>
}

/**
 * Attaches the devnet report (decoded revert, trace, slot logs, RPC calls) to the test when `self` fails.
 *
 * **Details**
 *
 * A test Vitest aborts (a timeout, a cancelled run) is interrupted, and Vitest takes no annotation for it by then: its report goes to a file
 * under the reports folder (`<logsDir>/reports`), and the path is printed to stderr. Other interruptions get no
 * report.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const annotateOnFailure =
  <const D extends Devnet.Devnet.Any>(config: D, context: AnnotationTarget) =>
  <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R | Devnet.Services<D>> =>
    // Only `self` is interruptible: an aborted test's fiber is interrupted, and would stop before its report.
    Effect.uninterruptibleMask((restore) =>
      Effect.gen(function*() {
        const handle = yield* Devnet.tag(config)
        const chains = Object.values(handle.chains) as unknown as Parameters<typeof cursorOf>[0]
        const logFile = attached.get(handle)?.logFile
        const cursor = cursorOf(chains, logFile)
        const exit = yield* Effect.exit(restore(self))
        if (Exit.isSuccess(exit)) return yield* exit
        const aborted = context.signal?.aborted === true
        if (!aborted && Cause.hasInterruptsOnly(exit.cause)) return yield* exit
        const reportsDir = attached.get(handle)?.reportsDir ?? defaultReportsDir()
        yield* Effect.promise(async () => {
          const error = aborted ? context.signal?.reason : Cause.squash(exit.cause)
          const report = await buildReport({ error, chains, cursor, logFile })
          if (!aborted) return void (await context.annotate(report, "devnet"))
          const { task } = context
          writeReportFile(reportsDir, { file: task.file?.name, name: task.fullName ?? task.name ?? task.id }, report)
        }).pipe(Effect.ignore)
        return yield* exit
      })
    ) as never

/**
 * The options of `DevnetTest.layer`: `@effect/vitest`'s layer options, when failing tests get the devnet report, and
 * whether each test runs isolated.
 *
 * @stability unstable
 * @category models
 * @since 0.0.5
 */
export interface LayerOptions {
  readonly timeout?: Duration.Input | undefined
  readonly memoMap?: Layer.MemoMap | undefined
  readonly excludeTestServices?: boolean | undefined
  readonly attachments?: "on-failure" | "never" | undefined
  /**
   * `true` runs each test under `DevnetTest.isolated`: a snapshot before it, a revert after it and a funded
   * `TestAccount`. `false` (default) shares the devnet's state between the block's tests.
   */
  readonly isolate?: boolean | undefined
  /** How each test's `TestAccount` is funded, with `isolate: true`. */
  readonly fund?: { readonly native?: bigint | undefined; readonly feeToken?: bigint | undefined } | undefined
}

/**
 * A block `DevnetTest.layer` returns, with or without a name.
 *
 * @stability unstable
 * @category models
 * @since 0.0.5
 */
export interface Block<R> {
  (f: (it: Vitest.MethodsNonLive<R>) => void): void
  (name: string, f: (it: Vitest.MethodsNonLive<R>) => void): void
}

/**
 * `@effect/vitest`'s `layer` over `attach(config)`: the block's tests get the devnet's services, and failing
 * `it.effect` tests (in nested `it.layer` blocks too) carry the devnet report.
 *
 * **Details**
 *
 * By default the block's tests share the devnet's state: what one test writes, the next one sees. With
 * `isolate: true`, each test runs between a snapshot and a revert, with a `TestAccount` of its own, as under
 * `it.layer(DevnetTest.isolated(config, { fund }), { buildPerTest: true })`. Isolation costs about 10 ms a test.
 *
 * `excludeTestServices` is `true` by default: under `TestClock`, waits on the nodes would never end. Chain time is
 * the devnet's own (`ChainClock`), not `TestClock`.
 *
 * **Example** (Isolating each test)
 *
 * ```ts
 * DevnetTest.layer(Local, { isolate: true })("vault", (it) => {
 *   it.effect("deposits", () =>
 *     Effect.gen(function*() {
 *       const l1 = yield* Devnet.chain(Local, "l1")
 *       const account = yield* DevnetTest.TestAccount
 *       yield* l1.send({ account, to: vault, value: 1n })
 *     }))
 * })
 * ```
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layer: {
  <const D extends Devnet.Devnet.Any>(
    config: D,
    options: LayerOptions & { readonly isolate: true }
  ): Block<Devnet.Services<D> | TestAccount>
  <const D extends Devnet.Devnet.Any>(
    config: D,
    options?: LayerOptions & { readonly isolate?: false | undefined; readonly fund?: undefined }
  ): Block<Devnet.Services<D>>
} = <const D extends Devnet.Devnet.Any>(
  config: D,
  options: LayerOptions = {}
): Block<Devnet.Services<D> | TestAccount> => {
  const { attachments, isolate, fund, ...rest } = options
  const run = vitestLayer(attach(config), {
    excludeTestServices: true,
    timeout: "60 seconds",
    ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined))
  })
  const report = effectBody<Effect.Effect<unknown, unknown, unknown>>((context, effect) =>
    annotateOnFailure(config, context)(effect)
  )
  const wrapIt = <It extends object>(it: It): It =>
    attachments === "never" ? it : new Proxy(it, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver)
        if (key === "effect") return wrapTest(value as object, report)
        if (key !== "layer") return value
        return (...layerArgs: Array<unknown>) => {
          const block = (value as (...args: Array<unknown>) => (...args: Array<unknown>) => void)(...layerArgs)
          return (...args: Array<unknown>) =>
            block(...args.map((arg) => typeof arg === "function" ? (inner: object) => arg(wrapIt(inner)) : arg))
        }
      }
    })
  const body = (f: (it: object) => void) => (it: object) => {
    const outer = wrapIt(it) as Vitest.MethodsNonLive<Devnet.Services<D>>
    if (isolate !== true) return f(outer)
    outer.layer(isolated(config, fund === undefined ? undefined : { fund }), { buildPerTest: true })(f as never)
  }
  return ((...args: Array<unknown>) =>
    (run as (...args: Array<unknown>) => void)(
      ...args.map((arg) => typeof arg === "function" ? body(arg as (it: object) => void) : arg)
    )) as never
}
