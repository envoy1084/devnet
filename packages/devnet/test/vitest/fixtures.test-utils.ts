import * as Fs from "node:fs"
import * as Os from "node:os"
import * as Path from "node:path"
import { createVitest } from "vitest/node"

/** The fixture Vitest projects, run programmatically the way Vitest tests itself. */
export const fixtureRoot = (name: string) => Path.join(import.meta.dirname, "..", "fixtures", "vitest", name)

export interface FixtureRun {
  readonly records: ReadonlyArray<Record<string, unknown>>
  readonly tests: ReadonlyArray<{
    readonly name: string
    readonly state: string | undefined
    readonly annotations: ReadonlyArray<{ readonly message: string; readonly type: string }>
    readonly errors: ReadonlyArray<string>
  }>
  /** Errors outside any test, such as a global setup that threw. */
  readonly unhandled: ReadonlyArray<string>
}

/** Runs a fixture project once and returns what its tests recorded and how each ended. */
export const runFixture = async (
  name: string,
  options: { readonly maxWorkers?: number | undefined; readonly env?: Readonly<Record<string, string>> } = {}
): Promise<FixtureRun> => {
  const directory = Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-fixture-"))
  const out = Path.join(directory, "records.jsonl")
  Fs.writeFileSync(out, "")
  const env = { DEVNET_FIXTURE_OUT: out, ...options.env }
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]))
  Object.assign(process.env, env)
  try {
    const vitest = await createVitest({
      root: fixtureRoot(name),
      run: true,
      watch: false,
      reporters: [{}],
      ...(options.maxWorkers === undefined ? {} : { maxWorkers: options.maxWorkers })
    } as never)
    try {
      await vitest.start()
      type Task = (typeof files)[number]["tasks"][number]
      const flatten = (tasks: ReadonlyArray<Task>): ReadonlyArray<Task> =>
        tasks.flatMap((task) => (task.type === "suite" ? flatten(task.tasks) : [task]))
      const files = vitest.state.getFiles()
      const tests = files.flatMap((file) =>
        flatten(file.tasks).map((task) => ({
          name: task.name,
          state: task.result?.state,
          annotations:
            (task as { readonly annotations?: ReadonlyArray<{ message: string; type: string }> }).annotations ??
              [],
          errors: (task.result?.errors ?? []).map((error) => String(error.message))
        }))
      )
      const records = Fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
      const unhandled = vitest.state.getUnhandledErrors().map((error) =>
        error instanceof Error ? error.message : String(error)
      )
      return { records, tests, unhandled }
    } finally {
      await vitest.close()
    }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    Fs.rmSync(directory, { recursive: true, force: true })
  }
}
