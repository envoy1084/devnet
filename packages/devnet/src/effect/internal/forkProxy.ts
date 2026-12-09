/**
 * A loopback proxy in front of a fork's upstream: anvil forks `http://127.0.0.1:<port>`, and the proxy adds the real
 * URL and headers, so an RPC provider's API key never appears on anvil's command line (which every user of the
 * machine can read with `ps`).
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import type * as Scope from "effect/Scope"
import * as Http from "node:http"

import * as DevnetError from "../DevnetError.ts"
import * as Source from "../Source.ts"

const readBody = (request: Http.IncomingMessage) =>
  new Promise<Buffer>((resolve, reject) => {
    const chunks: Array<Buffer> = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => resolve(Buffer.concat(chunks)))
    request.on("error", reject)
  })

// One JSON-RPC error for a request the upstream could not answer; the message names no URL.
const unreachable = (body: Buffer, cause: unknown) => {
  let id: unknown = null
  try {
    id = (JSON.parse(body.toString("utf8")) as { readonly id?: unknown }).id ?? null
  } catch {
    id = null
  }
  const detail = cause instanceof Error ? cause.name : "error"
  return JSON.stringify({
    jsonrpc: "2.0",
    id,
    error: { code: -32603, message: `fork upstream unreachable (${detail})` }
  })
}

/**
 * Serves a proxy to `url` with `headers` on `127.0.0.1` until the scope closes; its URL.
 *
 * @internal
 */
export const forkProxy = (
  url: Redacted.Redacted<string>,
  headers: Readonly<Record<string, Redacted.Redacted<string>>>
): Effect.Effect<string, DevnetError.DevnetError, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.callback<Http.Server, DevnetError.DevnetError>((resume) => {
      const upstream = Redacted.value(url)
      const extra = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, Redacted.value(value)]))
      const server = Http.createServer((request, response) => {
        void readBody(request).then(async (body) => {
          try {
            const answer = await fetch(upstream, {
              method: request.method ?? "POST",
              headers: { "content-type": request.headers["content-type"] ?? "application/json", ...extra },
              ...(request.method === "GET" || request.method === "HEAD" ? {} : { body: new Uint8Array(body) })
            })
            response.writeHead(answer.status, {
              "content-type": answer.headers.get("content-type") ?? "application/json"
            })
            response.end(Buffer.from(await answer.arrayBuffer()))
          } catch (cause) {
            response.writeHead(502, { "content-type": "application/json" })
            response.end(unreachable(body, cause))
          }
        })
      })
      server.once("error", (cause) =>
        resume(Effect.fail(
          new DevnetError.DevnetError({
            module: "Anvil",
            method: "forkProxy",
            reason: new DevnetError.PortUnavailable({ host: "127.0.0.1", port: 0, cause })
          })
        )))
      server.listen({ host: "127.0.0.1", port: 0 }, () => resume(Effect.succeed(server)))
    }),
    (server) =>
      Effect.callback<void>((resume) => {
        server.closeAllConnections()
        server.close(() => resume(Effect.void))
      })
  ).pipe(Effect.map((server) => `http://127.0.0.1:${(server.address() as { readonly port: number }).port}`))

const isHttp = (url: Redacted.Redacted<string>) => /^https?:\/\//i.test(Redacted.value(url))

/**
 * A fork source whose HTTP upstreams are reached through loopback proxies that hold their URLs and headers; other
 * sources unchanged.
 *
 * @internal
 */
export const proxiedSource = Effect.fnUntraced(function*(source: Source.Source) {
  if (!Source.isFork(source) || !source.urls.some(isHttp)) return source
  const urls: Array<string | Redacted.Redacted<string>> = []
  for (const url of source.urls) urls.push(isHttp(url) ? yield* forkProxy(url, source.headers) : url)
  // Headers go to the upstream through the proxy; a non-HTTP upstream (WebSocket, IPC) still needs them from anvil.
  const keepsHeaders = !source.urls.every(isHttp)
  // The fields of a valid fork source, so the union of pinning options (block or transaction) holds.
  return Source.fork(
    {
      ...source.options,
      url: urls,
      blockNumber: source.blockNumber,
      transactionHash: source.transactionHash,
      chainId: source.chainId,
      headers: keepsHeaders ? source.headers : undefined,
      state: source.state
    } as unknown as Parameters<typeof Source.fork>[0]
  )
})
