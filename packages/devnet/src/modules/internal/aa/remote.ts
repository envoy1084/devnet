/**
 * `aa`'s services as a test worker sees them: clients on the bundler and paymaster the main process serves, so their
 * state (mempools, policies) lives in one place and is reverted with the chains.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as HttpRouter from "effect/http/HttpRouter"
import type * as Layer from "effect/Layer"
import { http } from "viem"

import type * as Bundler from "../../../effect/Bundler.ts"
import * as DevnetError from "../../../effect/DevnetError.ts"
import { jsonRpcApp } from "../../../effect/internal/httpListen.ts"
import type { EntryPointVersion } from "./catalogue.ts"
import type { PaymasterState } from "./outputs.ts"
import type * as Policies from "./paymaster/policies.ts"

/**
 * What the main process records for a worker, per chain.
 *
 * @internal
 */
export interface AaEntry {
  /** The chain's `aa` server, whose `/aa` route flushes the bundler. */
  readonly base: string
  readonly bundler: string | undefined
  readonly paymaster: string | undefined
  readonly kind: Bundler.Kind
}

const failed = (method: string, cause: unknown) =>
  new DevnetError.DevnetError({
    module: "aa",
    method,
    reason: new DevnetError.ModuleFailed({ module: "aa", phase: "Attach", cause })
  })

const call = (url: string, method: string, params: ReadonlyArray<unknown>) =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
      })
      const reply = (await response.json()) as {
        readonly error?: { readonly message: string }
        readonly result?: unknown
      }
      if (reply.error !== undefined) throw new Error(reply.error.message)
      return reply.result
    },
    catch: (cause) => failed(method, cause)
  })

/**
 * The `/aa` route of the main process's server: `aa_flush` runs the bundler's flush there.
 *
 * @internal
 */
export const controlRoutes = (started: Bundler.Started): Layer.Layer<never, never, HttpRouter.HttpRouter> =>
  HttpRouter.add(
    "POST",
    "/aa",
    jsonRpcApp((body) => {
      const { id, method } = body as { readonly id?: unknown; readonly method?: string }
      if (method !== "aa_flush") {
        return Effect.succeed({ jsonrpc: "2.0", id, error: { code: -32601, message: `aa: no method ${method}` } })
      }
      return started.flush.pipe(
        Effect.as({ jsonrpc: "2.0", id, result: null }),
        Effect.catch((error) => Effect.succeed({ jsonrpc: "2.0", id, error: { code: -32000, message: error.message } }))
      )
    })
  )

/**
 * A bundler served by the main process.
 *
 * @internal
 */
export const remoteBundler = (
  entry: AaEntry & { readonly bundler: string },
  entryPoints: ReadonlyArray<{ readonly version: EntryPointVersion; readonly address: `0x${string}` }>
): Bundler.Started => ({
  transport: http(entry.bundler, { retryCount: 0 }),
  entryPoints,
  flush: Effect.asVoid(call(`${entry.base}/aa`, "aa_flush", [])),
  // The main process resyncs its bundler when the slot reverts.
  resync: Effect.void,
  url: entry.bundler
})

/**
 * A paymaster served by the main process. A policy with a `sponsor` function cannot cross processes.
 *
 * @internal
 */
export const remotePaymaster = (
  url: string,
  addresses: Readonly<Record<string, `0x${string}`>>
): PaymasterState => ({
  url,
  transport: http(url, { retryCount: 0 }),
  addresses,
  setPolicy: (policy: Policies.Policy) =>
    typeof policy.sponsor === "function"
      ? Effect.fail(
        new DevnetError.DevnetError({
          module: "aa",
          method: "paymaster.setPolicy",
          reason: new DevnetError.Unsupported({
            capability: "a sponsor function",
            engine: "a test worker, whose paymaster runs in the main process; use sponsor \"always\" or \"never\""
          })
        })
      )
      : Effect.asVoid(call(url, "devnet_setPolicy", [policy]))
})
