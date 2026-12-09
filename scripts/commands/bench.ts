import { Console, Effect, FileSystem, Option, Path } from "effect"
import { Command, Flag } from "effect/cli"
import { pathToFileURL } from "node:url"

import { type Budgets, formatTable, type Measurement, overBudget, summarize } from "../bench/measure.ts"
import { CheckFailed } from "../errors.ts"

const benchmarksModule = "packages/devnet/bench/benchmarks.ts"
const budgetsFile = "packages/devnet/bench/budgets.json"

interface Benchmark {
  readonly name: string
  readonly iterations: number
  readonly setup: () => Promise<{ readonly run: () => Promise<void>; readonly teardown: () => Promise<void> }>
}

// One untimed run first: the first call pays for module loading and caches, which a budget should not measure.
const measure = (benchmark: Benchmark): Effect.Effect<Measurement> =>
  Effect.promise(async () => {
    const { run, teardown } = await benchmark.setup()
    try {
      await run()
      const samples: Array<number> = []
      for (let index = 0; index < benchmark.iterations; index++) {
        const started = performance.now()
        await run()
        samples.push(performance.now() - started)
      }
      return { name: benchmark.name, samples }
    } finally {
      await teardown()
    }
  })

/**
 * `node scripts/bin.ts bench [--filter text] [--report file] [--check]`: runs the benchmarks against real anvil, prints
 * a table against the budgets, and with `--check` fails when one is over its budget times the tolerance.
 */
export const bench = Command.make("bench", {
  filter: Flag.String("filter").pipe(
    Flag.withDescription("Run only benchmarks whose name contains this"),
    Flag.optional
  ),
  report: Flag.String("report").pipe(Flag.withDescription("Write the summaries as JSON to this file"), Flag.optional),
  check: Flag.Boolean("check").pipe(
    Flag.withDescription("Fail when a benchmark is over budget"),
    Flag.withDefault(false)
  )
}, ({ check, filter, report }) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const module = yield* Effect.promise(() =>
      import(pathToFileURL(path.resolve(benchmarksModule)).href) as Promise<{
        readonly benchmarks: ReadonlyArray<Benchmark>
      }>
    )
    const budgets = JSON.parse(yield* fs.readFileString(budgetsFile)) as Budgets
    const selected = module.benchmarks.filter((benchmark) =>
      Option.isNone(filter) || benchmark.name.includes(filter.value)
    )
    const summaries = []
    for (const benchmark of selected) {
      const summary = summarize(yield* measure(benchmark))
      yield* Console.error(`${benchmark.name}: p50 ${summary.p50.toFixed(1)} ms`)
      summaries.push(summary)
    }
    const table = formatTable(summaries, budgets)
    yield* Console.log(table)
    if (Option.isSome(report)) {
      yield* fs.makeDirectory(path.dirname(report.value), { recursive: true })
      yield* fs.writeFileString(report.value, JSON.stringify(summaries, null, 2))
    }
    const summaryFile = process.env.GITHUB_STEP_SUMMARY
    if (summaryFile !== undefined) yield* fs.writeFileString(summaryFile, `## Benchmarks\n\n${table}\n`, { flag: "a" })
    if (!check) return
    const problems = overBudget(
      summaries,
      Option.isNone(filter)
        ? budgets
        : {
          ...budgets,
          p50: Object.fromEntries(
            summaries.flatMap((summary) =>
              budgets.p50[summary.name] === undefined ? [] : [[summary.name, budgets.p50[summary.name]!]]
            )
          )
        }
    )
    if (problems.length > 0) return yield* CheckFailed.make({ check: "bench", problems })
  })).pipe(Command.withDescription("Run the benchmarks against real anvil and compare them with their budgets"))
