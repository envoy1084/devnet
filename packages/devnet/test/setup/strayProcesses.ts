// Fails the run when a process the tests started outlives them. Every test that spawns a process owns it through a
// scope; this catches a scope that was never closed, a process group that ignored its signal, or a fixture that forked.
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as path from "node:path"

interface Listed {
  readonly pid: number
  readonly parent: number
  readonly command: string
}

// This checkout's fixtures only: another checkout of the repository (a worktree) runs its own tests.
const fixtures = `${path.resolve(import.meta.dirname, "..", "fixtures")}/`

// Another project's anvil keeps its live parent; only an orphan (adopted by pid 1) or a fixture of ours is a stray. The
// bundler tests' Alto and Rundler processes count too.
const isCandidate = (process: Listed) =>
  process.command.includes(fixtures) ||
  (process.parent === 1 &&
    (/(^|\/)(anvil|rundler)(\s|$)/.test(process.command) || process.command.includes("esm/cli/alto.js")))

const list = Effect.gen(function*() {
  const output = yield* ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
    spawner.string(ChildProcess.make("ps", ["-Ao", "pid=,ppid=,command="]))
  )
  const listed = Arr.flatMap(output.split("\n"), (line): Array<Listed> => {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    return match === null ? [] : [{ pid: Number(match[1]), parent: Number(match[2]), command: match[3]! }]
  })
  return listed.filter(isCandidate)
}).pipe(Effect.provide(NodeServices.layer))

export default async function setup() {
  const before = new Set((await Effect.runPromise(list)).map((process) => process.pid))

  return async () => {
    const strays = (await Effect.runPromise(list)).filter((process) => !before.has(process.pid))
    if (strays.length === 0) return

    for (const stray of strays) globalThis.process.kill(stray.pid, "SIGKILL")
    throw new Error(
      `tests left ${strays.length} process(es) running (now killed):\n${
        strays.map((stray) => `  ${stray.pid} ${stray.command}`).join("\n")
      }`
    )
  }
}
