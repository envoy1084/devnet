import { assert, describe, it } from "@effect/vitest"
import { execFileSync, spawn } from "node:child_process"
import * as path from "node:path"
import * as readline from "node:readline"

import { fixture } from "../processes.test-utils.ts"
import { dataDirectory, isRefused, processesMentioning } from "./promise.test-utils.ts"

const packageRoot = path.join(import.meta.dirname, "..", "..")

// Runs the signals fixture and resolves once its devnet is ready.
const startFixture = (dataDir: string, ...flags: ReadonlyArray<string>) => {
  const child = spawn(globalThis.process.execPath, [fixture("signals"), dataDir, ...flags], {
    cwd: packageRoot,
    stdio: ["ignore", "pipe", "inherit"],
    // Pid files of its own: every devnet sweeps orphans of dead owners at startup, so another test file's sweep
    // would stop the anvil the `handleSignals: false` test expects to outlive the fixture.
    env: { ...globalThis.process.env, DEVNET_STATE_DIR: path.join(dataDir, "state") }
  })
  const exited = new Promise<{ readonly code: number | null; readonly signal: NodeJS.Signals | null }>((resolve) =>
    child.once("exit", (code, signal) => resolve({ code, signal }))
  )
  const ready = new Promise<string>((resolve, reject) => {
    const lines = readline.createInterface({ input: child.stdout })
    lines.on("line", (line) => {
      if (line.startsWith("ready ")) resolve(line.slice("ready ".length))
    })
    void exited.then((exit) => reject(new Error(`the fixture exited before it was ready: ${JSON.stringify(exit)}`)))
  })
  return { child, exited, ready }
}

// The processes a test expected to leave behind, stopped by pid.
const killLeftovers = (dataDir: string) => {
  const lines = execFileSync("ps", ["-ax", "-o", "pid=,command="], { encoding: "utf8" }).split("\n")
  for (const line of lines.filter((entry) => entry.includes(dataDir))) {
    globalThis.process.kill(Number(line.trim().split(/\s+/)[0]), "SIGKILL")
  }
}

describe("signal handling", () => {
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    it(`${signal} stops the devnet, then ends the process with ${signal}`, async () => {
      const data = dataDirectory()
      const { child, exited, ready } = startFixture(data.directory)
      const rpcUrl = await ready
      child.kill(signal)
      const exit = await exited

      assert.strictEqual(exit.signal, signal)
      assert.isTrue(await isRefused(rpcUrl))
      assert.deepStrictEqual(processesMentioning(data.directory), [])
      data.remove()
    })
  }

  it("a second SIGINT during cleanup ends the process at once", async () => {
    const data = dataDirectory()
    const { child, exited, ready } = startFixture(data.directory)
    await ready
    child.kill("SIGINT")
    child.kill("SIGINT")
    const exit = await exited

    assert.strictEqual(exit.signal, "SIGINT")
    killLeftovers(data.directory)
    data.remove()
  })

  it("with handleSignals: false, the process ends without stopping its devnet", async () => {
    const data = dataDirectory()
    const { child, exited, ready } = startFixture(data.directory, "--no-signals")
    await ready
    child.kill("SIGINT")
    const exit = await exited

    assert.strictEqual(exit.signal, "SIGINT")
    // The anvil outlives its owner: this is the orphan `handleSignals: false` leaves to the caller.
    assert.isAbove(processesMentioning(data.directory).length, 0)
    killLeftovers(data.directory)
    data.remove()
  })
})
