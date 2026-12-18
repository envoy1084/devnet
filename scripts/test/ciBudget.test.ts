import { assert, it } from "@effect/vitest"

import { ciDurations } from "../commands/ciBudget.ts"

it("measures the latest five complete pushes, even when the newest success was a partial rerun", () => {
  const run = {
    event: "push",
    conclusion: "success",
    run_attempt: 1,
    run_started_at: "2026-12-10T12:00:00Z",
    updated_at: "2026-12-10T12:01:30Z"
  }
  const workflow_runs = [
    { ...run, run_attempt: 2 },
    { ...run, event: "workflow_dispatch" },
    { ...run, conclusion: "failure" },
    ...[1, 2, 3, 4, 5, 6].map((minute) => ({ ...run, updated_at: `2026-12-10T12:0${minute}:00Z` }))
  ]

  assert.deepStrictEqual(ciDurations({ workflow_runs }), [60_000, 120_000, 180_000, 240_000, 300_000])
})
