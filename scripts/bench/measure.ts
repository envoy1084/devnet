/** Timings of one benchmark, in milliseconds. */
export interface Measurement {
  readonly name: string
  readonly samples: ReadonlyArray<number>
}

/** A benchmark's summary: the median, the 95th percentile and the mean, in milliseconds. */
export interface Summary {
  readonly name: string
  readonly iterations: number
  readonly p50: number
  readonly p95: number
  readonly mean: number
}

const nearestRank = (sorted: ReadonlyArray<number>, fraction: number) =>
  sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1))]!

/** Summarizes a benchmark's samples. */
export const summarize = (measurement: Measurement): Summary => {
  const sorted = [...measurement.samples].sort((a, b) => a - b)
  const mean = sorted.length === 0 ? 0 : sorted.reduce((total, sample) => total + sample, 0) / sorted.length
  return {
    name: measurement.name,
    iterations: sorted.length,
    p50: nearestRank(sorted, 0.5),
    p95: nearestRank(sorted, 0.95),
    mean
  }
}

/** The budget file: each benchmark's p50 budget in milliseconds, and how far past it a run may go. */
export interface Budgets {
  readonly tolerance: number
  readonly p50: Readonly<Record<string, number>>
}

/**
 * What breaks the budgets: a benchmark whose p50 is above its budget times the tolerance, a benchmark without a
 * budget, or a budget without a benchmark.
 */
export const overBudget = (summaries: ReadonlyArray<Summary>, budgets: Budgets): ReadonlyArray<string> => {
  const problems: Array<string> = []
  const measured = new Set(summaries.map((summary) => summary.name))
  for (const summary of summaries) {
    const budget = budgets.p50[summary.name]
    if (budget === undefined) problems.push(`${summary.name}: no budget`)
    else if (summary.p50 > budget * budgets.tolerance) {
      problems.push(
        `${summary.name}: p50 ${summary.p50.toFixed(1)} ms is over ${budgets.tolerance}x its ${budget} ms budget`
      )
    }
  }
  for (const name of Object.keys(budgets.p50)) {
    if (!measured.has(name)) problems.push(`${name}: budgeted but not measured`)
  }
  return problems
}

/** A Markdown table of the summaries against their budgets, for a job summary. */
export const formatTable = (summaries: ReadonlyArray<Summary>, budgets: Budgets): string =>
  [
    "| Benchmark | Runs | p50 | p95 | Budget (p50) |",
    "| --- | --- | --- | --- | --- |",
    ...summaries.map((summary) => {
      const budget = budgets.p50[summary.name]
      return `| ${summary.name} | ${summary.iterations} | ${summary.p50.toFixed(1)} ms | ${
        summary.p95.toFixed(1)
      } ms | ${budget === undefined ? "none" : `${budget} ms`} |`
    })
  ].join("\n")
