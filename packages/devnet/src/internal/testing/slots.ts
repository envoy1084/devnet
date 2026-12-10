/**
 * Worker slots: one devnet per slot, started in the main process before any worker exists, with its logs in a file
 * workers can read.
 *
 * @since 0.0.1
 */
import * as Context from "effect/Context"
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
 * Starts one slot in a scope of its own, closed by `close` (or by the parent scope).
 *
 * @internal
 */
export const startSlot = <D extends Devnet.Devnet.Any>(
  devnet: D,
  options: { readonly poolId: number; readonly logsDir: string }
): Effect.Effect<Slot, DevnetError.DevnetError, Devnet.Requirements<D> | Scope.Scope> =>
  Effect.gen(function*() {
    const scope = yield* Scope.fork(yield* Effect.scope)
    const close = Scope.close(scope, Exit.void)
    const logFile = Path.join(options.logsDir, `slot-${options.poolId}.log`)
    return yield* Effect.gen(function*() {
      const context = yield* Layer.buildWithScope(Layer.fresh(Devnet.layer(devnet)), scope)
      const handle = Context.get(context, Devnet.tag(devnet)) as unknown as Devnet.Handle<Devnet.Devnet.Any>
      yield* writeLogs(handle, logFile).pipe(Scope.provide(scope))
      const manifest = yield* handle.manifest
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
 * Starts `count` slots: the first alone, so a module cache it writes serves the others, then the rest at once
 * (bounded by `concurrency`). A failure closes every slot already started.
 *
 * @internal
 */
export const startSlots = <D extends Devnet.Devnet.Any>(
  devnet: D,
  options: { readonly count: number; readonly logsDir: string; readonly concurrency: number }
): Effect.Effect<ReadonlyArray<Slot>, DevnetError.DevnetError, Devnet.Requirements<D> | Scope.Scope> =>
  Effect.gen(function*() {
    const first = yield* startSlot(devnet, { poolId: 1, logsDir: options.logsDir })
    const rest = yield* Effect.forEach(
      Array.from({ length: options.count - 1 }, (_, index) => index + 2),
      (poolId) => startSlot(devnet, { poolId, logsDir: options.logsDir }),
      { concurrency: options.concurrency }
    ).pipe(Effect.onError(() => first.close))
    return [first, ...rest]
  })
