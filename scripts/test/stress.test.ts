import { assert, describe, it } from "@effect/vitest"

import { formatSummary, percentile, summarize } from "../commands/stress.ts"

const report = {
  testResults: [{
    name: "a.test.ts",
    assertionResults: [
      { fullName: "a 1", status: "passed", duration: 10 },
      { fullName: "a 2", status: "passed", duration: 30 },
      { fullName: "a 3", status: "failed", duration: 20 },
      { fullName: "a 4", status: "skipped", duration: null }
    ]
  }]
}

describe("stress", () => {
  it("summarizes a JSON report", () => {
    assert.deepStrictEqual(summarize(report), {
      passed: 2,
      failed: 1,
      failures: ["a 3"],
      durations: [10, 30, 20]
    })
  })

  it("takes nearest-rank percentiles", () => {
    assert.strictEqual(percentile([], 0.5), 0)
    assert.strictEqual(percentile([30, 10, 20], 0.5), 20)
    assert.strictEqual(percentile(Array.from({ length: 100 }, (_, index) => index + 1), 0.99), 99)
  })

  it("formats a Markdown table and lists failures", () => {
    const text = formatSummary([summarize(report)], "--repeats 1")

    assert.include(text, "| 1 | 2 | 1 | 20 ms | 30 ms |")
    assert.include(text, "- run 1: a 3")
  })
})
