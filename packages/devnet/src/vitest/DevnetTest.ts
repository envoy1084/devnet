/**
 * Devnet layers for `@effect/vitest`: a worker attaches to its slot (or starts a devnet of its own), each test can
 * run isolated with an account of its own, and failing tests carry the devnet report.
 *
 * **Example** (A test file)
 *
 * ```ts
 * import { DevnetTest } from "devnet/vitest/effect"
 *
 * DevnetTest.layer(Local)("vault", (it) => {
 *   it.layer(DevnetTest.isolated(Local), { buildPerTest: true })((it) => {
 *     it.effect("deposits", () =>
 *       Effect.gen(function*() {
 *         const l1 = yield* Devnet.chain(Local, "l1")
 *         const account = yield* DevnetTest.TestAccount
 *         yield* l1.send({ account, to: vault, value: 1n })
 *       }))
 *   })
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
import type { PrivateKeyAccount } from "viem/accounts"
import { inject } from "vitest"

import * as Accounts from "../effect/Accounts.ts"
import * as Devnet from "../effect/Devnet.ts"
import * as DevnetError from "../effect/DevnetError.ts"
import { AttachedIsolation } from "../effect/internal/attachedIsolation.ts"
import { buildReport, cursorOf } from "../internal/testing/attachments.ts"
import { decodeDescriptor, pickSlot } from "../internal/testing/descriptor.ts"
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
  leased: boolean
}

// What `attach` learned about each devnet handle it built: its slot's control channel and log file.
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
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const attach = <const D extends Devnet.Devnet.Any>(
  config: D
): Layer.Layer<Devnet.Services<D>, DevnetError.DevnetError> =>
  Layer.unwrap(Effect.sync(() => {
    const provided = inject("devnet:descriptor")
    if (provided === undefined) {
      return Devnet.layer(config).pipe(
        Layer.provide(nodePlatform as never),
        register(config, { session: crypto.randomUUID(), control: undefined, logFile: undefined })
      )
    }
    const descriptor = decodeDescriptor(provided)
    const slot = pickSlot(descriptor, process.env.VITEST_POOL_ID)
    if (Result.isFailure(slot)) return Layer.effectContext(Effect.fail(slot.failure))
    const control = { ...descriptor.control, slot: slot.success.poolId }
    return Devnet.layerAttach(config, slot.success.manifest).pipe(
      Layer.provide(NodeServices.layer),
      Layer.provide(Layer.succeed(AttachedIsolation, slotIsolation(control, config.identifier))),
      register(config, { session: descriptor.session, control, logFile: slot.success.logFile })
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
    const provided = inject("devnet:descriptor")
    const slot = provided === undefined
      ? undefined
      : pickSlot(decodeDescriptor(provided), process.env.VITEST_POOL_ID)
    const layer = slot !== undefined && Result.isSuccess(slot)
      ? Devnet.layerIsolated(config, slot.success.manifest)
      : Layer.fresh(Devnet.layer(config))
    return layer.pipe(
      Layer.provide(nodePlatform as never),
      register(config, { session: crypto.randomUUID(), control: undefined, logFile: undefined })
    )
  })) as never

/**
 * One test's isolation, for `it.layer(DevnetTest.isolated(config), { buildPerTest: true })`: a snapshot of every chain
 * and participant before the test and a revert after it, with `TestAccount` funded in between. Two tests at once on
 * one devnet fail with `Unsupported`.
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
      const control = info.control
      if (control === undefined) {
        const snapshot = yield* handle.snapshot
        yield* Effect.addFinalizer(() =>
          Effect.orDie(handle.revert(snapshot))
        )
      } else {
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
 * What `annotateOnFailure` needs of Vitest's test context: the running test and its `annotate`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AnnotationTarget {
  readonly task: { readonly id: string }
  readonly annotate: (message: string, type?: string) => Promise<unknown>
}

/**
 * Attaches the devnet report (decoded revert, trace, slot logs, RPC calls) to the test when `self` fails.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const annotateOnFailure =
  <const D extends Devnet.Devnet.Any>(config: D, context: AnnotationTarget) =>
  <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R | Devnet.Services<D>> =>
    Effect.gen(function*() {
      const handle = yield* Devnet.tag(config)
      const chains = Object.values(handle.chains) as unknown as Parameters<typeof cursorOf>[0]
      const logFile = attached.get(handle)?.logFile
      const cursor = cursorOf(chains, logFile)
      const exit = yield* Effect.exit(self)
      if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
        const error = Cause.squash(exit.cause)
        yield* Effect.promise(async () =>
          context.annotate(await buildReport({ error, chains, cursor, logFile }), "devnet")
        ).pipe(Effect.ignore)
      }
      return yield* exit
    }) as never

/**
 * `@effect/vitest`'s `layer` over `attach(config)`: the block's tests get the devnet's services, and failing
 * `it.effect` tests (in nested `it.layer` blocks too) carry the devnet report.
 *
 * **Details**
 *
 * `excludeTestServices` is `true` by default: under `TestClock`, waits on the nodes would never end. Chain time is
 * the devnet's own (`ChainClock`), not `TestClock`.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layer = <const D extends Devnet.Devnet.Any>(
  config: D,
  options: {
    readonly timeout?: Duration.Input | undefined
    readonly memoMap?: Layer.MemoMap | undefined
    readonly excludeTestServices?: boolean | undefined
    readonly attachments?: "on-failure" | "never" | undefined
  } = {}
): {
  (f: (it: Vitest.MethodsNonLive<Devnet.Services<D>>) => void): void
  (name: string, f: (it: Vitest.MethodsNonLive<Devnet.Services<D>>) => void): void
} => {
  const { attachments, ...rest } = options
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
  return ((...args: Array<unknown>) =>
    (run as (...args: Array<unknown>) => void)(
      ...args.map((arg) => typeof arg === "function" ? (it: object) => (arg as (it: object) => void)(wrapIt(it)) : arg)
    )) as never
}
