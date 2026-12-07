import { execFileSync } from "node:child_process"
import * as fs from "node:fs"
import * as http from "node:http"
import * as net from "node:net"
import * as os from "node:os"
import * as path from "node:path"

/** A fresh data directory for one devnet, so its processes can be found by path; removed by `remove`. */
export const dataDirectory = () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "devnet-promise-"))
  return { directory, remove: () => fs.rmSync(directory, { recursive: true, force: true }) }
}

/** The command lines of running processes that mention `text`. */
export const processesMentioning = (text: string): ReadonlyArray<string> =>
  execFileSync("ps", ["-ax", "-o", "command="], { encoding: "utf8" }).split("\n").filter((line) => line.includes(text))

/** Whether nothing accepts connections at `url`. */
export const isRefused = (url: string) =>
  new Promise<boolean>((resolve) => {
    const { hostname, port } = new URL(url)
    const socket = net.connect({ host: hostname, port: Number(port) })
    socket.once("connect", () => {
      socket.destroy()
      resolve(false)
    })
    socket.once("error", () => resolve(true))
  })

/** A local port a server holds until `release`. */
export const occupiedPort = () =>
  new Promise<{ readonly port: number; readonly release: () => Promise<void> }>((resolve) => {
    const server = net.createServer().listen({ host: "127.0.0.1", port: 0 }, () => {
      const { port } = server.address() as net.AddressInfo
      resolve({ port, release: () => new Promise((done) => server.close(() => done())) })
    })
  })

/**
 * An HTTP server that accepts requests and never answers them until `release`, so a fork of it hangs at startup;
 * `requested` resolves on the first request.
 */
export const silentUpstream = () =>
  new Promise<{
    readonly url: string
    readonly requested: Promise<void>
    readonly requests: () => number
    readonly release: () => Promise<void>
  }>((resolve) => {
    let count = 0
    let onRequest: () => void = () => {}
    const requested = new Promise<void>((done) => (onRequest = done))
    const sockets = new Set<net.Socket>()
    const server = http.createServer(() => {
      count++
      onRequest()
    })
    server.on("connection", (socket) => void sockets.add(socket))
    server.listen({ host: "127.0.0.1", port: 0 }, () => {
      const { port } = server.address() as net.AddressInfo
      resolve({
        url: `http://127.0.0.1:${port}`,
        requested,
        requests: () => count,
        release: () =>
          new Promise((done) => {
            for (const socket of sockets) socket.destroy()
            server.close(() => done())
          })
      })
    })
  })

/** The status of a GET to `path`. */
export const status = async (url: string, path: string): Promise<number> => (await fetch(new URL(path, url))).status
