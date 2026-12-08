import { Array as Arr, Console, Effect, FileSystem, Option, Order, Path, Schema } from "effect"
import { Command, Flag } from "effect/cli"

import { CheckFailed } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

const fixture = "packages/devnet/test/fixtures/vitest/stress"

const Report = Schema.Struct({
  testResults: Schema.Array(Schema.Struct({
    name: Schema.String,
    assertionResults: Schema.Array(Schema.Struct({
      fullName: Schema.String,
      status: Schema.String,
      duration: Schema.optional(Schema.NullOr(Schema.Number))
    }))
  }))
})

/** The outcome of one stress run: how many tests passed and failed, the failures by name, and test durations. */
export interface RunSummary {
  readonly passed: number
  readonly failed: number
  readonly failures: ReadonlyArray<string>
  readonly durations: ReadonlyArray<number>
}

/** Reads Vitest's JSON report into a summary. */
export const summarize = (report: typeof Report.Type): RunSummary => {
  const results = report.testResults.flatMap((file) => file.assertionResults)
  const failed = results.filter((result) => result.status === "failed")
  return {
    passed: results.filter((result) => result.status === "passed").length,
    failed: failed.length,
    failures: failed.map((result) => result.fullName),
    durations: results.flatMap((result) => (typeof result.duration === "number" ? [result.duration] : []))
  }
}

/** The value at `fraction` (0 to 1) of sorted `values`, nearest rank; 0 when there are none. */
export const percentile = (values: ReadonlyArray<number>, fraction: number): number => {
  const sorted = Arr.sort(values, Order.Number)
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1))]!
}

/** A Markdown summary of the concurrent runs, for the job summary. Durations are reported, never asserted. */
export const formatSummary = (runs: ReadonlyArray<RunSummary>, settings: string): string => {
  const rows = runs.map((run, index) => {
    const p50 = percentile(run.durations, 0.5).toFixed(0)
    const p99 = percentile(run.durations, 0.99).toFixed(0)
    return `| ${index + 1} | ${run.passed} | ${run.failed} | ${p50} ms | ${p99} ms |`
  })
  const failures = runs.flatMap((run, index) => run.failures.map((name) => `- run ${index + 1}: ${name}`))
  return [
    `## Stress gate (${settings})`,
    "",
    "| Run | Passed | Failed | p50 per test (all repeats) | p99 |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    ...(failures.length === 0 ? [] : ["", "### Failures", "", ...failures])
  ].join("\n")
}

const run = Effect.fn("stress")(function*(options: {
  readonly repeats: number
  readonly concurrent: number
}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "devnet-stress-" })
  const settings = `--repeats ${options.repeats} --sequence.shuffle, ${options.concurrent} runs at once`
  const summaries = yield* Effect.forEach(Arr.range(1, options.concurrent), (index) =>
    Effect.gen(function*() {
      const output = path.join(directory, `run-${index}.json`)
      // A failing run exits 1; its report says what failed.
      yield* tools.run("node_modules/.bin/vitest", [
        "run",
        "--root",
        fixture,
        "--repeats",
        String(options.repeats),
        "--sequence.shuffle",
        "--reporter=json",
        `--outputFile=${output}`
      ], { acceptExitCodes: [0, 1] })
      const text = yield* fs.readFileString(output)
      return summarize(yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Report))(text))
    }), { concurrency: "unbounded" })
  const summary = formatSummary(summaries, settings)
  const target = Option.fromNullishOr(process.env.GITHUB_STEP_SUMMARY)
  yield* Option.match(target, {
    onNone: () => Console.log(summary),
    onSome: (file) => fs.writeFileString(file, `${summary}\n`, { flag: "a" })
  })
  const problems = summaries.flatMap((summary, index) =>
    summary.passed === 0
      ? [`run ${index + 1}: no test passed`]
      : summary.failures.map((name) => `run ${index + 1}: ${name}`)
  )
  if (problems.length > 0) return yield* CheckFailed.make({ check: "stress", problems })
  yield* Console.log("stress: ok")
}, Effect.scoped)

export const stress = Command.make("stress", {
  repeats: Flag.Int("repeats").pipe(Flag.withDefault(20), Flag.withDescription("Repeats of every test")),
  concurrent: Flag.Int("concurrent").pipe(
    Flag.withDefault(2),
    Flag.withDescription("Vitest processes run at once, for CPU contention")
  )
}).pipe(
  Command.withDescription("Run the Vitest fixture suite under parallel load; any failure fails the gate"),
  Command.withHandler(run)
)
