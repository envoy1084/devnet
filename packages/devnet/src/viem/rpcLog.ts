/**
 * The last JSON-RPC calls of a devnet client, for failure reports and debugging.
 *
 * @stability unstable
 * @since 0.0.1
 */
import { redactText } from "./internal/redact.ts"

/**
 * One JSON-RPC call: its method, redacted parameters, timing and outcome.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface RpcEntry {
  readonly id: number
  readonly method: string
  /** As JSON, redacted (URLs reduced to their host) and cut to 2 KB. */
  readonly params: string
  /** `performance.now()` when the call started: monotonic, never the wall clock. */
  readonly startedAt: number
  readonly durationMs: number
  readonly outcome: "pending" | "ok" | "error" | "aborted"
  readonly error?: { readonly code?: number | undefined; readonly message: string } | undefined
}

/**
 * A fixed-size log of the last calls, oldest first.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface RpcLog {
  readonly entries: () => ReadonlyArray<RpcEntry>
  readonly tail: (count: number) => ReadonlyArray<RpcEntry>
  readonly clear: () => void
  /** Records the start of a call and returns the function that records its end. */
  readonly start: (method: string, params: unknown) => (
    outcome: "ok" | "error" | "aborted",
    error?: { readonly code?: number | undefined; readonly message: string } | undefined
  ) => void
}

const maxParamsLength = 2048

const serialize = (params: unknown) => {
  let json: string
  try {
    json = JSON.stringify(params, (_, value) => typeof value === "bigint" ? value.toString() : value) ?? "undefined"
  } catch {
    json = "<unserializable>"
  }
  // Redaction only shortens URLs, so the head of a large payload (anvil_loadState, anvil_setCode) is enough; the
  // margin keeps a URL cut at the edge from changing what survives truncation.
  const head = json.slice(0, maxParamsLength + 256)
  const redacted = redactText([], head)
  return redacted.length > maxParamsLength || head.length < json.length
    ? `${redacted.slice(0, maxParamsLength)}…`
    : redacted
}

/**
 * Creates an RPC log that keeps the last `size` calls (200 by default).
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export function createRpcLog(size = 200): RpcLog {
  let ring: Array<RpcEntry | undefined> = new Array(size)
  let next = 0
  let count = 0
  let ids = 0

  const entries = () => {
    const out: Array<RpcEntry> = []
    for (let offset = count; offset > 0; offset--) out.push(ring[(next - offset + size) % size]!)
    return out
  }

  return {
    entries,
    tail: (n) => entries().slice(-n),
    clear: () => {
      ring = new Array(size)
      next = 0
      count = 0
    },
    start: (method, params) => {
      const slot = next
      const entry: RpcEntry = {
        id: ++ids,
        method,
        params: serialize(params),
        startedAt: performance.now(),
        durationMs: 0,
        outcome: "pending"
      }
      ring[slot] = entry
      next = (next + 1) % size
      count = Math.min(count + 1, size)
      return (outcome, error) => {
        // The slot may hold a newer call by now; only the call's own entry is completed.
        if (ring[slot] !== entry) return
        ring[slot] = { ...entry, durationMs: performance.now() - entry.startedAt, outcome, error }
      }
    }
  }
}
