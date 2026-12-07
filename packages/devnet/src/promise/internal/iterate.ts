/**
 * @since 0.0.1
 */
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"

import type { CallOptions } from "../types.ts"
import type { FacadeState } from "./runtime.ts"

// Carries the signal's reason through the stream, so `next()` rejects with exactly that value.
class AbortedIteration {
  readonly reason: unknown
  constructor(reason: unknown) {
    this.reason = reason
  }
}

const abortedBy = (signal: AbortSignal) =>
  Effect.callback<never, AbortedIteration>((resume) => {
    const onAbort = () => resume(Effect.fail(new AbortedIteration(signal.reason)))
    if (signal.aborted) return onAbort()
    signal.addEventListener("abort", onAbort, { once: true })
    return Effect.sync(() => signal.removeEventListener("abort", onAbort))
  })

/**
 * A stream of a handle as an `AsyncIterable`: a fresh one per call. It ends when the handle stops, its pending
 * `next()` rejects with `signal.reason` when the signal aborts, and `break` runs the stream's finalizers.
 *
 * @internal
 */
export const iterate = <A>(
  state: FacadeState,
  stream: Stream.Stream<A, unknown, never>,
  options?: CallOptions
): AsyncIterable<A> => {
  const signal = options?.signal
  const ended = stream.pipe(Stream.interruptWhen(Deferred.await(state.closed)))
  const bounded = signal === undefined ? ended : ended.pipe(Stream.interruptWhen(abortedBy(signal)))
  const iterable = Stream.toAsyncIterable(bounded)
  return {
    [Symbol.asyncIterator]: () => {
      const iterator = iterable[Symbol.asyncIterator]()
      return {
        next: () =>
          iterator.next().catch((error: unknown) => {
            throw error instanceof AbortedIteration ? error.reason : error
          }),
        return: (value?: unknown) =>
          iterator.return === undefined ? Promise.resolve({ done: true, value }) : iterator.return(value)
      } as AsyncIterator<A>
    }
  }
}
