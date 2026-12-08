import { type ChildProcess, spawn } from "node:child_process"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as readline from "node:readline"

const packageRoot = path.join(import.meta.dirname, "..", "..")
const main = path.join(packageRoot, "src", "cli", "main.ts")

/** A fixture config's path. */
export const config = (name: string): string => path.join(import.meta.dirname, "fixtures", `${name}.config.ts`)

/** A temporary directory, with its own process state directory so sweeps of other tests never see these processes. */
export const workspace = () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "devnet-cli-"))
  return {
    directory,
    env: { DEVNET_STATE_DIR: path.join(directory, "state") } as Readonly<Record<string, string>>,
    file: (name: string) => path.join(directory, name),
    remove: () => fs.rmSync(directory, { recursive: true, force: true })
  }
}

/** Runs the CLI to completion: its exit code, stdout and stderr. */
export const run = (args: ReadonlyArray<string>, env: Readonly<Record<string, string>> = {}) =>
  new Promise<{ readonly code: number | null; readonly stdout: string; readonly stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [main, ...args], {
      cwd: packageRoot,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"]
    })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => (stdout += chunk))
    child.stderr.on("data", (chunk) => (stderr += chunk))
    child.once("exit", (code) => resolve({ code, stdout, stderr }))
  })

/** A long-running CLI command: resolves `ready` with the first stdout line matching `marker`. */
export const start = (args: ReadonlyArray<string>, marker: RegExp, env: Readonly<Record<string, string>> = {}) => {
  const child: ChildProcess = spawn(process.execPath, [main, ...args], {
    cwd: packageRoot,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"]
  })
  let output = ""
  child.stderr!.on("data", (chunk) => (output += chunk))
  const exited = new Promise<{ readonly code: number | null; readonly signal: NodeJS.Signals | null }>((resolve) =>
    child.once("exit", (code, signal) => resolve({ code, signal }))
  )
  const lines: Array<string> = []
  const ready = new Promise<string>((resolve, reject) => {
    readline.createInterface({ input: child.stdout! }).on("line", (line) => {
      lines.push(line)
      if (marker.test(line)) resolve(line)
    })
    void exited.then((exit) =>
      reject(new Error(`the CLI exited before it was ready: ${JSON.stringify(exit)}\n${output}${lines.join("\n")}`))
    )
  })
  return { child, exited, ready, lines }
}

/** Whether an RPC URL answers `eth_chainId`; the chain id when it does. */
export const chainIdAt = async (url: string): Promise<number | undefined> => {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] })
    })
    return Number(((await response.json()) as { readonly result: string }).result)
  } catch {
    return undefined
  }
}
