import * as Arr from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"

class CommandFailed extends Data.TaggedError("CommandFailed")<{
  readonly command: string
  readonly exitCode: number
}> {
  override get message() {
    return `${this.command} exited with code ${this.exitCode}`
  }
}

export const run = Effect.fn("run")(function*(
  command: string,
  args: ReadonlyArray<string>,
  options?: { readonly cwd?: string | undefined }
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const exitCode = yield* spawner.exitCode(
    ChildProcess.make(command, args, {
      cwd: options?.cwd,
      extendEnv: true,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit"
    })
  )
  if (exitCode !== ChildProcessSpawner.ExitCode(0)) {
    return yield* new CommandFailed({ command: Arr.join(Arr.prepend(args, command), " "), exitCode })
  }
})
