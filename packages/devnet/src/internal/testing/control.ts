/**
 * The control channel: workers ask the main process to snapshot, revert or reset their slot, so every isolation
 * participant (chains, sponsors, bundler mempools, paymaster policies, modules) is handled where it lives.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import type * as Scope from "effect/Scope"
import * as Crypto from "node:crypto"

import { isDevnetError } from "../../effect/DevnetError.ts"
import { listen } from "../../effect/internal/httpListen.ts"
import type { Slot } from "./slots.ts"

/**
 * The slot calls the control channel answers.
 *
 * @internal
 */
export interface ControlCalls {
  /** Snapshots the slot's devnet, or only `chain` when given. */
  readonly devnet_snapshot: {
    readonly params: { readonly slot: number; readonly chain?: string | undefined }
    readonly result: { readonly id: string }
  }
  readonly devnet_revert: {
    readonly params: { readonly slot: number; readonly id: string; readonly release?: boolean | undefined }
    readonly result: null
  }
  readonly devnet_baseline: { readonly params: { readonly slot: number }; readonly result: null }
  readonly devnet_status: { readonly params: { readonly slot: number }; readonly result: Record<string, unknown> }
}

const sameToken = (given: string | undefined, token: string) => {
  const a = Buffer.from(given ?? "")
  const b = Buffer.from(token)
  return a.length === b.length && Crypto.timingSafeEqual(a, b)
}

const failure = (id: unknown, code: number, message: string, data?: unknown) =>
  HttpServerResponse.jsonUnsafe({ jsonrpc: "2.0", id: id ?? null, error: { code, message, data } })

/**
 * Serves the control channel on `127.0.0.1` until the scope closes. `slots` is read on every call, so a rebuild that
 * replaces the slots is seen at once. Every call needs `authorization: Bearer <token>`.
 *
 * @internal
 */
export const serveControl = (
  slots: () => ReadonlyArray<Slot>,
  token: string
): Effect.Effect<string, never, Scope.Scope> => {
  let next = 0
  const slotOf = (index: number) => slots().find((slot) => slot.poolId === index)
  const call = (method: string, params: Record<string, unknown>): Effect.Effect<unknown, unknown> => {
    const slot = slotOf(Number(params.slot))
    if (slot === undefined) return Effect.fail(new Error(`no slot ${String(params.slot)}`))
    switch (method) {
      case "devnet_snapshot": {
        const chain = params.chain === undefined ? undefined : String(params.chain)
        const handles: Readonly<Record<string, { readonly snapshot: typeof slot.handle.snapshot }>> = slot.handle.chains
        if (chain !== undefined && !Object.hasOwn(handles, chain)) {
          return Effect.fail(new Error(`no chain ${chain} on slot ${slot.poolId}`))
        }
        return Effect.map(chain === undefined ? slot.handle.snapshot : handles[chain]!.snapshot, (snapshot) => {
          const id = `${slot.poolId}/${next++}`
          slot.snapshots.set(id, snapshot)
          return { id }
        })
      }
      case "devnet_revert": {
        const id = String(params.id)
        const snapshot = slot.snapshots.get(id)
        if (snapshot === undefined) return Effect.fail(new Error(`no snapshot ${id} on slot ${slot.poolId}`))
        if (params.release === true) slot.snapshots.delete(id)
        return Effect.as(slot.handle.revert(snapshot), null)
      }
      case "devnet_baseline":
        return Effect.sync(() => slot.snapshots.clear()).pipe(Effect.andThen(slot.handle.reset), Effect.as(null))
      case "devnet_status":
        return slot.handle.status
      default:
        return Effect.fail(new Error(`unknown method ${method}`))
    }
  }
  const app = Effect.gen(function*() {
    const request = yield* HttpServerRequest.HttpServerRequest
    const bearer = request.headers.authorization?.replace(/^Bearer /, "")
    if (!sameToken(bearer, token)) return HttpServerResponse.text("unauthorized", { status: 401 })
    const body = yield* request.json.pipe(Effect.option)
    if (body._tag === "None") return failure(null, -32700, "parse error")
    const { id, method, params } = body.value as {
      readonly id?: unknown
      readonly method?: string
      readonly params?: Record<string, unknown>
    }
    const exit = yield* Effect.exit(call(String(method), params ?? {}))
    if (exit._tag === "Success") return HttpServerResponse.jsonUnsafe({ jsonrpc: "2.0", id, result: exit.value })
    const error = exit.cause.reasons.find((reason) => reason._tag === "Fail")?.error
    return failure(
      id,
      -32000,
      error instanceof Error ? error.message : "control call failed",
      isDevnetError(error) ? { tag: error.reason._tag } : undefined
    )
  })
  return listen(app, { port: 0, host: "127.0.0.1" }).pipe(Effect.orDie)
}

/**
 * Calls the control channel from a worker; rejects with the server's message when the call fails, and the reason tag
 * of a `DevnetError` (`{ tag }`) as the rejection's `cause`.
 *
 * @internal
 */
export const callControl = async <M extends keyof ControlCalls>(
  control: { readonly url: string; readonly token: string },
  method: M,
  params: ControlCalls[M]["params"],
  signal?: AbortSignal
): Promise<ControlCalls[M]["result"]> => {
  const response = await fetch(control.url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${control.token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    ...(signal === undefined ? {} : { signal })
  })
  if (!response.ok) throw new Error(`devnet: the control channel refused ${method} (HTTP ${response.status})`)
  const reply = await response.json() as {
    readonly result?: ControlCalls[M]["result"]
    readonly error?: { readonly message: string; readonly data?: unknown }
  }
  if (reply.error !== undefined) {
    throw new Error(`devnet: ${method} failed: ${reply.error.message}`, { cause: reply.error.data })
  }
  return reply.result as ControlCalls[M]["result"]
}
