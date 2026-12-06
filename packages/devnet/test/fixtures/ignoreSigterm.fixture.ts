// Listens like anvil and ignores SIGTERM, so only SIGKILL stops it.
import * as http from "node:http"

process.on("SIGTERM", () => console.log("ignoring SIGTERM"))

const server = http.createServer((_request, response) => response.end())
server.listen({ host: "127.0.0.1", port: 0 }, () => {
  console.log(`Listening on 127.0.0.1:${(server.address() as { readonly port: number }).port}`)
})
