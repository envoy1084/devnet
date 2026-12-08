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

describe("devnet vite plugin attached to a running devnet", () => {
  it("runs one worker on that devnet and isolates its chains per test", async () => {
    const { records, tests } = await runFixture("attached", { maxWorkers: 3 })
    const record = (name: string) => records.find((entry) => entry.test === name)!

    assert.isTrue(tests.every((test) => test.state === "pass"))
    assert.lengthOf(tests, 5)
    assert.strictEqual(record("writes").poolId, "1")
    assert.strictEqual(record("writes").rpcUrl, record("writes").upUrl)
    assert.strictEqual(record("writes").funded, (10n ** 20n).toString())
    assert.strictEqual(record("reads").holder, "0")
    assert.deepInclude(record("snapshots"), { chainReverted: "0", reset: "0" })
    assert.strictEqual(record("effect").reverted, "0")
    assert.strictEqual(record("effect-clean").holder, "0")
  })

  it("fails when the manifest is missing or from another declaration", async () => {
    const missing = await runFixture("attached", { env: { DEVNET_FIXTURE_ATTACH: ".devnet/missing.json" } })
    const stale = await runFixture("attached", { env: { DEVNET_FIXTURE_MANIFEST: "stale" } })

    assert.lengthOf(missing.tests, 0)
    assert.include(missing.unhandled[0], "does not exist; start one with `devnet up` first")
    assert.lengthOf(stale.tests, 0)
    assert.include(stale.unhandled[0], "was started from a different declaration")
  })
})
