import { assert, describe, it } from "@effect/vitest"

import { formatTable, overBudget, summarize } from "../bench/measure.ts"

const budgets = { tolerance: 1.5, p50: { fast: 10, slow: 10, idle: 5 } }

describe("bench", () => {
  it("summarizes samples by nearest rank", () => {
    const summary = summarize({ name: "fast", samples: [5, 1, 4, 2, 3] })
    assert.deepStrictEqual(summary, { name: "fast", iterations: 5, p50: 3, p95: 5, mean: 3 })
  })

  it("reports benchmarks over budget times the tolerance, unbudgeted ones and unmeasured budgets", () => {
    const problems = overBudget(
      [
        summarize({ name: "fast", samples: [14] }),
        summarize({ name: "slow", samples: [16] }),
        summarize({ name: "new", samples: [1] })
      ],
      budgets
    )
    assert.deepStrictEqual(problems, [
      "slow: p50 16.0 ms is over 1.5x its 10 ms budget",
      "new: no budget",
      "idle: budgeted but not measured"
    ])
  })

  it("formats a Markdown table", () => {
    const table = formatTable([summarize({ name: "fast", samples: [2, 4] })], budgets)
    assert.include(table, "| fast | 2 | 2.0 ms | 4.0 ms | 10 ms |")
  })
})
