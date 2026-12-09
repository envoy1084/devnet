// scripts/test.ts
// Starts `devnet up`, waits until it is ready, runs src/main.ts against it, and stops it with SIGINT, as Ctrl-C does.
import { spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { createInterface } from "node:readline"

// The `devnet` binary, run from source. In your own project, spawn `node_modules/.bin/devnet` instead.
const cli = "node_modules/devnet/src/cli/main.ts"
const startupTimeout = AbortSignal.timeout(60_000)

// #region orchestrate
const up = spawn(process.execPath, [cli, "up"], { stdio: ["ignore", "pipe", "inherit"] })
const exited = once(up, "exit")

try {
  // `devnet up` prints this line after it wrote .devnet/manifest.json and .devnet/.env.
  await new Promise<void>((resolve, reject) => {
    createInterface({ input: up.stdout }).on("line", (line) => {
      console.log(`[devnet up] ${line}`)
      if (line.startsWith("Press Ctrl-C")) resolve()
    })
    void exited.then(([code]) => reject(new Error(`devnet up exited with ${code} before it was ready`)))
    startupTimeout.addEventListener("abort", () => reject(new Error("devnet up was not ready after 60 seconds")))
  })

  const app = spawn(process.execPath, ["src/main.ts"], { stdio: "inherit" })
  const [code] = await once(app, "exit")
  if (code !== 0) throw new Error(`src/main.ts exited with ${code}`)
} finally {
  up.kill("SIGINT")
  await exited
}
// #endregion

if (existsSync(".devnet/manifest.json")) throw new Error("devnet up left .devnet/manifest.json behind")
console.log("ok")
