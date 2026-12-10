/**
 * One URL in front of several bundler processes, one per EntryPoint: Alto validates factories correctly only when it
 * serves a single EntryPoint, and Rundler bundles on demand only with a single builder.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"

import type * as DevnetError from "../../DevnetError.ts"
import { listen } from "../httpListen.ts"
import type { ResyncGate } from "./resyncGate.ts"

/**
 * One bundler process behind the router.
 */
interface RoutedBundler {
  readonly entryPoint: string
  /** Read on every request: a restarted process may listen elsewhere. */
  readonly url: () => string
}

// Lookups answered by whichever bundler knows the operation.
const firstFound = new Set([
  "eth_getUserOperationReceipt",
  "eth_getUserOperationByHash",
  "pimlico_getUserOperationStatus",
  "rundler_getUserOperationStatus"
])

// Debug calls that act on every bundler.
const everyone = new Set([
  "debug_bundler_clearState",
  "debug_bundler_clearMempool",
  "debug_bundler_setBundlingMode",
  "debug_bundler_sendBundleNow"
])

/**
 * The header devnet's own bundler transports send, so the router tells them from a client of the user's.
 *
 * @internal
 */
export const ownClientHeaders: Readonly<Record<string, string>> = { "x-devnet-client": "aa" }

interface Request {
  readonly id?: unknown
  readonly method: string
  readonly params?: ReadonlyArray<unknown>
}

interface Reply {
  readonly jsonrpc: "2.0"
  readonly id: unknown
  readonly result?: unknown
  readonly error?: unknown
}

const forward = (url: string, request: Request): Effect.Effect<Reply> =>
  Effect.promise(async () => {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: request.id ?? 1,
          method: request.method,
          params: request.params ?? []
        })
      })
      return (await response.json()) as Reply
    } catch (cause) {
      return { jsonrpc: "2.0", id: request.id ?? null, error: { code: -32603, message: (cause as Error).message } }
    }
  })

/**
 * Where a request goes: the bundler of the EntryPoint it names, or every bundler for lookups and debug calls.
 *
 * @internal
 */
export const route = (
  bundlers: ReadonlyArray<RoutedBundler>,
  request: Request
): { readonly kind: "one"; readonly bundler: RoutedBundler } | {
  readonly kind: "first-found" | "everyone" | "union"
} => {
  if (request.method === "eth_supportedEntryPoints") return { kind: "union" }
  if (firstFound.has(request.method)) return { kind: "first-found" }
  if (everyone.has(request.method)) return { kind: "everyone" }
  const named = (request.params ?? []).find((param) =>
    typeof param === "string" && bundlers.some((bundler) => bundler.entryPoint.toLowerCase() === param.toLowerCase())
  ) as string | undefined
  const bundler = named === undefined
    ? bundlers[0]!
    : bundlers.find((candidate) => candidate.entryPoint.toLowerCase() === named.toLowerCase())!
  return { kind: "one", bundler }
}

const answer = (bundlers: ReadonlyArray<RoutedBundler>, request: Request): Effect.Effect<Reply> => {
  const target = route(bundlers, request)
  const all = Effect.forEach(bundlers, (bundler) => forward(bundler.url(), request), { concurrency: "unbounded" })
  switch (target.kind) {
    case "one":
      return forward(target.bundler.url(), request)
    case "union":
      return Effect.succeed({ jsonrpc: "2.0", id: request.id ?? null, result: bundlers.map((b) => b.entryPoint) })
    case "first-found":
      return Effect.map(
        all,
        (replies) => replies.find((reply) => reply.result !== null && reply.result !== undefined) ?? replies[0]!
      )
    case "everyone":
      return Effect.map(all, (replies) => replies.find((reply) => reply.error !== undefined) ?? replies[0]!)
  }
}

/**
 * Serves the router on `127.0.0.1` until the scope closes; its URL. Every JSON-RPC request passes `gate` first, so a
 * bundler is resynced after a revert whoever reaches it: the main process, a test worker or a client of the URL.
 *
 * With `flushOnReceipt`, a receipt request for an operation still queued flushes the bundlers and is answered again,
 * unless it comes from devnet's own transports (`ownClientHeaders`): a client of the user's cannot call `flush`, so
 * waiting for its operation bundles it, while devnet's clients keep operations queued until `flush`.
 * `onBundlingMode` hears each bundling mode a client sets, and `explain` adds a note to error messages that hide their
 * cause.
 *
 * @internal
 */
export const serveRouter = (
  bundlers: ReadonlyArray<RoutedBundler>,
  gate: Pick<ResyncGate, "ready" | "touch">,
  options?: {
    readonly flushOnReceipt?: Effect.Effect<void, DevnetError.DevnetError> | undefined
    readonly onBundlingMode?: ((mode: unknown) => void) | undefined
    /** A note to append to a bundler's error message, for errors whose cause the message does not say. */
    readonly explain?: ((message: string) => string | undefined) | undefined
  }
): Effect.Effect<string, never, Scope.Scope> =>
  listen(
    Effect.gen(function*() {
      const request = yield* HttpServerRequest.HttpServerRequest
      if (request.method === "GET") return HttpServerResponse.text("ok")
      const resynced = yield* Effect.result(gate.ready)
      if (Result.isFailure(resynced)) {
        return HttpServerResponse.jsonUnsafe({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32603, message: resynced.failure.message }
        })
      }
      gate.touch()
      const flush = request.headers["x-devnet-client"] === undefined ? options?.flushOnReceipt : undefined
      const explained = (answered: Reply): Reply => {
        const error = answered.error as { readonly message?: unknown } | null | undefined
        if (typeof error?.message !== "string") return answered
        const note = options?.explain?.(error.message)
        return note === undefined
          ? answered
          : { ...answered, error: { ...error, message: `${error.message}. ${note}` } }
      }
      const reply = (item: Request): Effect.Effect<Reply> => Effect.map(replyRaw(item), explained)
      const replyRaw = (item: Request): Effect.Effect<Reply> => {
        if (item.method === "debug_bundler_setBundlingMode") {
          return Effect.tap(answer(bundlers, item), (answered) =>
            Effect.sync(() => {
              if (answered.error === undefined) options?.onBundlingMode?.(item.params?.[0])
            }))
        }
        return flush === undefined || item.method !== "eth_getUserOperationReceipt"
          ? answer(bundlers, item)
          : Effect.flatMap(answer(bundlers, item), (first) =>
            first.result !== null ? Effect.succeed(first) : flush.pipe(
              Effect.andThen(answer(bundlers, item)),
              Effect.catch((error) =>
                Effect.succeed<Reply>({
                  jsonrpc: "2.0",
                  id: item.id ?? null,
                  error: { code: -32603, message: error.message }
                })
              )
            ))
      }
      const body = yield* request.json.pipe(Effect.orElseSucceed(() => undefined))
      if (Array.isArray(body)) {
        return HttpServerResponse.jsonUnsafe(yield* Effect.forEach(body as ReadonlyArray<Request>, reply))
      }
      if (typeof body !== "object" || body === null) {
        return HttpServerResponse.jsonUnsafe({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "parse error" }
        })
      }
      return HttpServerResponse.jsonUnsafe(yield* reply(body as unknown as Request))
    }),
    { port: 0, host: "127.0.0.1" }
  ).pipe(Effect.orDie)
