import { Console, Effect, FileSystem, Schema } from "effect"
import { Argument, Command } from "effect/cli"

import { summarize } from "../bench/measure.ts"
import { CheckFailed, SetupError } from "../errors.ts"

const Runs = Schema.fromJsonString(Schema.Struct({
  workflow_runs: Schema.Array(Schema.Struct({
    event: Schema.String,
    conclusion: Schema.String,
    run_attempt: Schema.Number,
    run_started_at: Schema.String,
    updated_at: Schema.String
  }))
}))

// A rerun can contain only the last failed job, so its wall time cannot stand in for a full run.
export const ciDurations = (runs: typeof Runs.Type) =>
  runs.workflow_runs
    .filter((run) => run.event === "push" && run.conclusion === "success" && run.run_attempt === 1)
    .slice(0, 5)
    .map((run) => Date.parse(run.updated_at) - Date.parse(run.run_started_at))

export const ciBudget = Command.make(
  "ci-budget",
  { file: Argument.String("file") },
  ({ file }) =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const runs = yield* Schema.decodeUnknownEffect(Runs)(yield* fs.readFileString(file))
      const samples = ciDurations(runs)
      if (samples.some((ms) => !Number.isFinite(ms) || ms <= 0)) {
        return yield* SetupError.make({ message: "CI returned an invalid run duration" })
      }
      if (samples.length < 5) {
        return yield* Console.log(`Waiting for five full CI runs. Found ${samples.length}.`)
      }
      const { p50, p95 } = summarize({ name: "CI", samples })
      yield* Console.log(`Last five full CI runs in seconds: ${samples.map((ms) => ms / 1000).join(", ")}`)
      yield* Console.log(`p50 ${p50 / 1000}s, p95 ${p95 / 1000}s`)
      const problems = []
      if (p50 > 60_000) problems.push("Median CI time exceeded 60 seconds")
      if (p95 > 120_000) problems.push("95th percentile CI time exceeded 120 seconds")
      if (problems.length > 0) return yield* CheckFailed.make({ check: "ci-budget", problems })
    })
).pipe(Command.withDescription("Check the wall time of recent successful CI pushes to main"))
