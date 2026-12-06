// A JSON-RPC server for readiness tests. It listens on 127.0.0.1 with an OS-chosen port and prints
// "Listening on 127.0.0.1:<port>" as anvil does. Flags:
//   --chain-id <hex>    the eth_chainId result (default 0x7a69)
//   --ready-after <n>   eth_chainId and GET /health fail for the first n - 1 requests each (default 1: ready at once)
//   --exit-code <c>     the exit code for POST /exit (default 3)
// Readiness is counted in requests, not time, so tests never depend on timers.
import * as http from "node:http"

const flag = (name: string, fallback: string) => {
  const index = process.argv.indexOf(`--${name}`)
  return index === -1 ? fallback : process.argv[index + 1]!
}

const chainId = flag("chain-id", "0x7a69")
const readyAfter = Number(flag("ready-after", "1"))
const exitCode = Number(flag("exit-code", "3"))
let rpcRequests = 0
let healthRequests = 0

const server = http.createServer((request, response) => {
  if (request.method === "POST" && request.url === "/exit") {
    response.end("bye", () => process.exit(exitCode))
    return
  }
  if (request.method === "GET" && request.url === "/health") {
    healthRequests++
    response.statusCode = healthRequests >= readyAfter ? 200 : 503
    response.end()
    return
  }

  let body = ""
  request.on("data", (chunk) => (body += chunk))
  request.on("end", () => {
    const { id, method } = JSON.parse(body) as { readonly id: number; readonly method: string }
    response.setHeader("content-type", "application/json")
    if (method !== "eth_chainId") {
      response.end(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32601, message: "method not found" } }))
      return
    }
    rpcRequests++
    response.end(JSON.stringify(
      rpcRequests >= readyAfter
        ? { jsonrpc: "2.0", id, result: chainId }
        : { jsonrpc: "2.0", id, error: { code: -32000, message: "still starting" } }
    ))
  })
})

server.listen({ host: "127.0.0.1", port: 0 }, () => {
  const address = server.address() as { readonly port: number }
  console.log(`Listening on 127.0.0.1:${address.port}`)
})
