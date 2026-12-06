// Starts a grandchild that keeps running, prints "grandchild <pid>", then listens like anvil.
import { spawn } from "node:child_process"
import * as http from "node:http"

// The fixture's own path as an argument lets the stray-process check recognise the grandchild.
const grandchild = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", import.meta.filename], {
  stdio: "ignore"
})
console.log(`grandchild ${grandchild.pid}`)

const server = http.createServer((_request, response) => response.end())
server.listen({ host: "127.0.0.1", port: 0 }, () => {
  console.log(`Listening on 127.0.0.1:${(server.address() as { readonly port: number }).port}`)
})
