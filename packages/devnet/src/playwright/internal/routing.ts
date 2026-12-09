/**
 * RPC routing: the dApp under test is built with stable sentinel URLs (`http://devnet.invalid/rpc/<chain>`,
 * `ws://devnet.invalid/ws/<chain>`; `.invalid` never resolves), and each test's browser context forwards them to its
 * worker's chains. HTTP goes through `fetch` from Node; WebSockets through a bridge to the chain's socket, because
 * Playwright's `connectToServer` cannot reach anvil.
 *
 * @since 0.0.1
 */
import type { BrowserContext, Route } from "@playwright/test"

/**
 * The sentinel host.
 *
 * @internal
 */
export const sentinelHost = "devnet.invalid"

/**
 * The sentinel URLs of a chain.
 *
 * @internal
 */
export const sentinelUrls = (chain: string) => ({
  http: `http://${sentinelHost}/rpc/${chain}`,
  ws: `ws://${sentinelHost}/ws/${chain}`
})

/**
 * The chain a sentinel URL names, or `undefined` for any other URL.
 *
 * @internal
 */
export const sentinelChain = (url: string, kind: "rpc" | "ws"): string | undefined => {
  const parsed = new URL(url)
  if (parsed.hostname !== sentinelHost) return undefined
  const match = new RegExp(`^/${kind}/([^/]+)/?$`).exec(parsed.pathname)
  return match === null ? undefined : decodeURIComponent(match[1]!)
}

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "*"
}

/**
 * Forwards one routed request: a preflight gets CORS headers, a POST goes to the chain's URL, an unknown chain gets
 * a 404 naming the chains there are.
 *
 * @internal
 */
export const forward = async (
  request: { readonly url: string; readonly method: string; readonly body: string | null },
  chains: Readonly<Record<string, { readonly rpcUrl: string }>>
): Promise<{ readonly status: number; readonly headers: Record<string, string>; readonly body: string }> => {
  if (request.method === "OPTIONS") return { status: 204, headers: cors, body: "" }
  const name = sentinelChain(request.url, "rpc")
  const chain = name === undefined || !Object.hasOwn(chains, name) ? undefined : chains[name]
  if (chain === undefined) {
    return {
      status: 404,
      headers: { ...cors, "content-type": "text/plain" },
      body: `devnet: no chain for ${request.url}; the chains are ${Object.keys(chains).join(", ")}`
    }
  }
  const response = await fetch(chain.rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: request.body ?? ""
  })
  return {
    status: response.status,
    headers: { ...cors, "content-type": response.headers.get("content-type") ?? "application/json" },
    body: await response.text()
  }
}

/**
 * Routes the sentinel URLs of `context` to `chains`.
 *
 * @internal
 */
export const installRouting = async (
  context: BrowserContext,
  chains: Readonly<Record<string, { readonly rpcUrl: string; readonly wsUrl: string }>>
): Promise<void> => {
  await context.route(`http://${sentinelHost}/**`, async (route: Route) => {
    const request = route.request()
    await route.fulfill(
      await forward({ url: request.url(), method: request.method(), body: request.postData() }, chains)
    )
  })
  await context.routeWebSocket(`ws://${sentinelHost}/**`, (socket) => {
    const name = sentinelChain(socket.url(), "ws")
    const chain = name === undefined || !Object.hasOwn(chains, name) ? undefined : chains[name]
    if (chain === undefined) return void socket.close({ code: 1008, reason: `devnet: no chain for ${socket.url()}` })
    const upstream = new WebSocket(chain.wsUrl)
    // Messages the page sends before the chain's socket opens wait for it.
    const queued: Array<string | Buffer> = []
    upstream.onopen = () => {
      for (const frame of queued.splice(0)) upstream.send(typeof frame === "string" ? frame : new Uint8Array(frame))
    }
    upstream.onmessage = (event) => socket.send(typeof event.data === "string" ? event.data : String(event.data))
    upstream.onclose = () => void socket.close().catch(() => undefined)
    socket.onMessage((frame) => {
      if (upstream.readyState === WebSocket.OPEN) {
        upstream.send(typeof frame === "string" ? frame : new Uint8Array(frame))
      } else queued.push(frame)
    })
    socket.onClose(() => upstream.close())
  })
}
