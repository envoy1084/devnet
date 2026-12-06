/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Schedule from "effect/Schedule"
import type * as Scope from "effect/Scope"

interface Owner {
  readonly pid: number
  readonly createdAt: number
}

const isAlive = (pid: number) => {
  try {
    globalThis.process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: the process exists but belongs to another user.
    return (error as { readonly code?: string }).code === "EPERM"
  }
}

// Another process holds the lock while it downloads; there is no cross-process signal to wait on, so the waiter
// checks again on this interval until the holder releases it or dies.
const retryInterval = "100 millis"

/**
 * Holds a lock named `path` until the scope closes. The lock is a directory, since creating one is atomic, holding
 * `owner.json` with the holder's pid; a lock whose holder is no longer running is broken.
 *
 * @internal
 */
export const acquire: (path: string) => Effect.Effect<
  void,
  PlatformError.PlatformError,
  FileSystem.FileSystem | Path.Path | Scope.Scope
> = Effect.fnUntraced(function*(path) {
  const fs = yield* FileSystem.FileSystem
  const paths = yield* Path.Path
  const ownerFile = paths.join(path, "owner.json")
  const owner: Owner = { pid: globalThis.process.pid, createdAt: Date.now() }

  const tryOnce = fs.makeDirectory(path).pipe(
    Effect.andThen(fs.writeFileString(ownerFile, JSON.stringify(owner))),
    Effect.as(true),
    Effect.catchReason("PlatformError", "AlreadyExists", () =>
      fs.readFileString(ownerFile).pipe(
        Effect.map((text) => JSON.parse(text) as Owner),
        // A lock directory without a readable owner is being created right now, or was left half-written.
        Effect.orElseSucceed((): Owner | undefined => undefined),
        Effect.flatMap((holder) =>
          holder !== undefined && !isAlive(holder.pid)
            ? Effect.as(fs.remove(path, { recursive: true }), false)
            : Effect.succeed(false)
        )
      ))
  )

  yield* Effect.acquireRelease(
    tryOnce.pipe(Effect.repeat({ until: (acquired) => acquired, schedule: Schedule.spaced(retryInterval) })),
    () => Effect.ignore(fs.remove(path, { recursive: true }))
  )
})
