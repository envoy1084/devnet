import { assert, describe, it } from "@effect/vitest"

import { runFixture } from "./fixtures.test-utils.ts"

describe("devnet vite plugin", () => {
  it("starts the slots before the workers, caps the workers to them, and keeps the user's global setup", async () => {
    const { records, tests } = await runFixture("basic", { maxWorkers: 3 })

    assert.deepStrictEqual(tests.map((test) => test.state), ["pass", "pass", "pass"])
    assert.lengthOf(records, 3)
    for (const record of records) {
      assert.strictEqual(record.slots, 2)
      assert.strictEqual(record.user, "kept")
      assert.include(["1", "2"], record.poolId)
    }
    const urls = records[0]!.rpcUrls as ReadonlyArray<string>
    assert.notStrictEqual(urls[0], urls[1])
  })

  it("works from an explicit global setup with setupDevnet", async () => {
    const { records, tests } = await runFixture("explicit")

    assert.deepStrictEqual(tests.map((test) => test.state), ["pass"])
    assert.strictEqual(records[0]!.slots, 1)
    assert.strictEqual(records[0]!.poolId, "1")
  })
})
