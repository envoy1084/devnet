/**
 * Worker slots: one devnet per slot, started in the main process before any worker exists, with its logs in a file
 * workers can read.
 *
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as Fs from "node:fs"
import * as Path from "node:path"

import * as Devnet from "../../effect/Devnet.ts"
import type * as DevnetError from "../../effect/DevnetError.ts"
import type { SnapshotValue } from "../../effect/internal/snapshotStore.ts"
import { StartupObserver } from "../../effect/internal/startup.ts"
import { formatFailure } from "../formatError.ts"

/**
 * One running slot: its devnet, the manifest workers attach with, its log file, and the snapshots workers took
 * through the control channel (by id).
 *
 * @internal
 */
export interface Slot {
  readonly poolId: number
  readonly handle: Devnet.Handle<Devnet.Devnet.Any>
  readonly manifest: Devnet.Manifest
  readonly logFile: string
  readonly snapshots: Map<string, SnapshotValue>
  readonly close: Effect.Effect<void>
}

const writeLogs = Effect.fnUntraced(function*(handle: Devnet.Handle<Devnet.Devnet.Any>, logFile: string) {
  const out = yield* Effect.acquireRelease(
    Effect.sync(() => {
      Fs.mkdirSync(Path.dirname(logFile), { recursive: true })
      return Fs.createWriteStream(logFile, { flags: "a" })
    }),
    (stream) => Effect.callback<void>((resume) => void stream.end(() => resume(Effect.void)))
  )
  yield* Stream.runForEach(
    handle.logs,
    (line) => Effect.sync(() => void out.write(`[${line.chain ?? "devnet"}/${line.source}] ${line.line}\n`))
  ).pipe(
    Effect.forkScoped
  )
})

/**
 * How far each slot's start got, by pool id: the startup nodes (`chain:l1`, `setup:l1`, `module:aa`) it began and has
 * not ended, and whether it started. A slot that has not begun has no entry.
 *
 * @internal
 */
export type StartupProgress = Map<number, { readonly nodes: Set<string>; started: boolean }>

/**
 * One line per slot of `count` that has not started: the startup nodes it waits on, or why it has not begun.
 *
 * @internal
 */
export const pendingSlots = (progress: StartupProgress, count: number): ReadonlyArray<string> =>
  Array.from({ length: count }, (_, index) => index + 1).flatMap((poolId) => {
    const entry = progress.get(poolId)
    if (entry?.started === true) return []
    if (entry === undefined) return [`slot ${poolId}: not begun, waits for a free start`]
    return entry.nodes.size === 0
      ? [`slot ${poolId}: finishing its start`]
      : [`slot ${poolId}: waiting on ${[...entry.nodes].join(", ")}`]
  })

/**
 * Starts one slot in a scope of its own, closed by `close` (or by the parent scope), recording its startup nodes in
 * `progress`. `observer` sees each startup event after `progress` does, and may hold a node back on its `begin`.
 *
 * @internal
 */
export const startSlot = <D extends Devnet.Devnet.Any>(
  devnet: D,
  options: {
    readonly poolId: number
    readonly logsDir: string
    readonly progress?: StartupProgress | undefined
    readonly observer?: StartupObserver | undefined
  }
): Effect.Effect<Slot, DevnetError.DevnetError, Devnet.Requirements<D> | Scope.Scope> =>
  Effect.gen(function*() {
    const scope = yield* Scope.fork(yield* Effect.scope)
    const close = Scope.close(scope, Exit.void)
    const logFile = Path.join(options.logsDir, `slot-${options.poolId}.log`)
    const entry = { nodes: new Set<string>(), started: false }
    options.progress?.set(options.poolId, entry)
    return yield* Effect.gen(function*() {
      const context = yield* Layer.buildWithScope(Layer.fresh(Devnet.layer(devnet)), scope).pipe(
        Effect.provideService(StartupObserver, (event) =>
          Effect.andThen(
            Effect.sync(() => {
              if (event.phase === "begin") entry.nodes.add(event.node)
              if (event.phase === "end") entry.nodes.delete(event.node)
            }),
            options.observer?.(event) ?? Effect.void
          ))
      )
      const handle = Context.get(context, Devnet.tag(devnet)) as unknown as Devnet.Handle<Devnet.Devnet.Any>
      yield* writeLogs(handle, logFile).pipe(Scope.provide(scope))
      const manifest = yield* handle.manifest
      entry.started = true
      return { poolId: options.poolId, handle, manifest, logFile, snapshots: new Map(), close }
    }).pipe(
      Effect.onError(() => close),
      // The slot's logs only reach its file once the devnet is up: a failed start leaves why there instead.
      Effect.tapError((error) =>
        Effect.sync(() => {
          Fs.mkdirSync(options.logsDir, { recursive: true })
          Fs.appendFileSync(logFile, `${formatFailure(error).join("\n")}\n`)
        })
      )
    )
  })

/**
 * Starts `count` slots at once (bounded by `concurrency`). Each slot after the first runs a chain's setup modules
 * only once the first slot's have ended, so the module cache the first one writes serves the others; their chains
 * and everything else start without waiting. A failure closes every slot already started.
 *
 * @internal
 */
export const startSlots = <D extends Devnet.Devnet.Any>(
  devnet: D,
  options: {
    readonly count: number
    readonly logsDir: string
    readonly concurrency: number
    readonly progress?: StartupProgress | undefined
  }
): Effect.Effect<ReadonlyArray<Slot>, DevnetError.DevnetError, Devnet.Requirements<D> | Scope.Scope> =>
  Effect.gen(function*() {
    const { logsDir, progress } = options
    // By setup node (`setup:l1`): ended in the first slot.
    const setupEnded = new Map<string, Deferred.Deferred<void>>()
    const ended = (node: string) => {
      const existing = setupEnded.get(node)
      if (existing !== undefined) return existing
      const deferred = Deferred.makeUnsafe<void>()
      setupEnded.set(node, deferred)
      return deferred
    }
    const observer = (poolId: number): NonNullable<StartupObserver> => ({ node, phase }) => {
      if (!node.startsWith("setup:")) return Effect.void
      if (poolId === 1) return phase === "end" ? Effect.asVoid(Deferred.succeed(ended(node), undefined)) : Effect.void
      return phase === "begin" ? Deferred.await(ended(node)) : Effect.void
    }
    const started: Array<Slot> = []
    return yield* Effect.forEach(
      Array.from({ length: options.count }, (_, index) => index + 1),
      (poolId) =>
        Effect.tap(
          startSlot(devnet, { poolId, logsDir, progress, observer: observer(poolId) }),
          (slot) => Effect.sync(() => started.push(slot))
        ),
      { concurrency: options.concurrency }
    ).pipe(Effect.onError(() => Effect.forEach(started, (slot) => slot.close, { discard: true })))
  })
