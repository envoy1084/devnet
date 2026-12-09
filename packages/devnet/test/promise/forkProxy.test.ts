import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum, fork } from "devnet"
import * as http from "node:http"
import type * as net from "node:net"
import { parseEther } from "viem"

import { dataDirectory, processesMentioning } from "./promise.test-utils.ts"

const secretQuery = "secret-query-0123456789"
const secretHeader = "secret-header-0123456789"

// A provider-like upstream: answers only requests that carry the API key header, by forwarding them to `target`.
const guardedUpstream = (target: string) =>
  new Promise<{ readonly url: string; readonly close: () => Promise<void> }>((resolve) => {
    const server = http.createServer((request, response) => {
      const chunks: Array<Buffer> = []
      request.on("data", (chunk: Buffer) => chunks.push(chunk))
      request.on("end", async () => {
        if (request.headers["x-api-key"] !== secretHeader || !request.url?.includes(secretQuery)) {
          response.writeHead(401).end()
          return
        }
        const answer = await fetch(target, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: Buffer.concat(chunks)
        })
        response.writeHead(answer.status, { "content-type": "application/json" }).end(await answer.text())
      })
    })
    server.listen({ host: "127.0.0.1", port: 0 }, () => {
      const { port } = server.address() as net.AddressInfo
      resolve({
        url: `http://127.0.0.1:${port}/v2?apikey=${secretQuery}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections()
            server.close(() => done())
          })
      })
    })
  })

describe("forks", () => {
  it("reach their upstream through a loopback proxy, so its key stays off anvil's command line", async () => {
    await using source = await createDevnet(defineDevnet({ id: "fork-upstream", chains: { l1: ethereum() } }), {
      handleSignals: false
    })
    const holder = "0x00000000000000000000000000000000000f0c0e"
    await source.l1.setBalance({ address: holder, value: parseEther("7") })
    const upstream = await guardedUpstream(source.l1.rpcUrl)
    const data = dataDirectory()
    {
      await using forked = await createDevnet(
        defineDevnet({
          id: "fork-proxied",
          chains: { main: ethereum({ source: fork({ url: upstream.url, headers: { "x-api-key": secretHeader } }) }) }
        }),
        { handleSignals: false, dataDir: data.directory }
      )
      const commandLines = processesMentioning(data.directory).join("\n")

      assert.strictEqual(await forked.main.client.getBalance({ address: holder }), parseEther("7"))
      assert.isNotEmpty(commandLines)
      assert.notInclude(commandLines, secretQuery)
      assert.notInclude(commandLines, secretHeader)
    }
    await upstream.close()
    data.remove()
  })
})
