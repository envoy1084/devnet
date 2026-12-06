// Prints whether PATH is set and the value of DEVNET_TEST_VALUE, then listens like anvil.
import * as http from "node:http"

console.log(`PATH set: ${process.env["PATH"] !== undefined}`)
console.log(`DEVNET_TEST_VALUE=${process.env["DEVNET_TEST_VALUE"] ?? ""}`)

const server = http.createServer((_request, response) => response.end())
server.listen({ host: "127.0.0.1", port: 0 }, () => {
  console.log(`Listening on 127.0.0.1:${(server.address() as { readonly port: number }).port}`)
})
