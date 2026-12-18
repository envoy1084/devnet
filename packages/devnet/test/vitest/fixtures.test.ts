import { assert, beforeAll, describe, it } from "@effect/vitest"

import { type FixtureRun, runFixture } from "./fixtures.test-utils.ts"

describe("devnetTest fixtures", () => {
  describe("isolation fixture", () => {
    let run: FixtureRun
    const byTest = (name: string) => run.records.find((record) => record.test === name)!
    const state = (name: string) => run.tests.find((test) => test.name === name)

    // Run the three files together so they exercise the same slot, including teardown between files.
    beforeAll(async () => {
      run = await runFixture("isolation")
      assert.deepStrictEqual(run.unhandled, [])
    })

    it("isolates tests and funds a different signer for each one", () => {
      assert.strictEqual(state("writes")?.state, "pass")
      assert.strictEqual(state("reads")?.state, "pass")
      assert.strictEqual(byTest("reads").holder, "0")
      assert.notStrictEqual(byTest("writes").account, byTest("reads").account)
      assert.strictEqual(byTest("writes").funded, "100000000000000000000")
      assert.strictEqual(byTest("writes").block, "0")
    })

    it("refuses concurrent tests on the same slot", () => {
      const concurrent = [state("concurrent one"), state("concurrent two")]
      assert.isTrue(concurrent.every((test) => test?.state === "fail"))
      assert.include(concurrent[0]!.errors[0], "one at a time")
    })

    it("restores nested snapshots and resets within a slot", () => {
      assert.strictEqual(state("nests isolate and reset inside a slot")?.state, "pass")
      assert.deepInclude(byTest("nested"), { afterInner: "0", afterReset: "0" })
      assert.strictEqual(state("snapshots and reverts one chain inside a slot")?.state, "pass")
      assert.strictEqual(byTest("chain").reverted, "0")
    })

    it("keeps writes when isolation is disabled", () => {
      assert.strictEqual(state("keeps a write")?.state, "pass")
      assert.strictEqual(state("sees it in the next test")?.state, "pass")
      assert.strictEqual(byTest("none").kept, "7")
    })

    it("gives an isolated file its own devnet", () => {
      assert.strictEqual(state("gets a devnet of its own")?.state, "pass")
      assert.notStrictEqual(byTest("private").rpcUrl, byTest("private").slotUrl)
    })
  })

  it("starts a devnet in each worker when there is no plugin", async () => {
    const { records, tests } = await runFixture("standalone")

    assert.deepStrictEqual(tests.map((test) => test.state), ["pass", "pass"])
    assert.isNull(records.find((record) => record.test === "standalone")!.descriptor)
    assert.strictEqual(records.find((record) => record.test === "standalone-isolated")!.holder, "0")
  })
})

describe("DevnetTest with the plugin", () => {
  it("attaches to the slot, isolates and snapshots through the control channel and annotates failing effects", async () => {
    const { records, tests } = await runFixture("effect")
    const record = (name: string) => records.find((entry) => entry.test === name)!
    const failed = tests.find((test) => test.name === "fails")!

    assert.strictEqual(record("effect-writes").rpcUrl, record("effect-writes").slotUrl)
    assert.strictEqual(record("effect-reads").holder, "0")
    assert.deepInclude(record("effect-snapshots"), { reverted: "0", dropped: "SnapshotNotFound", reset: "0" })
    assert.strictEqual(failed.state, "fail")
    assert.include(failed.annotations.find((annotation) => annotation.type === "devnet")?.message, "eth_blockNumber")
  })

  it.each(["plugin", "explicit"])("keeps what a test wrote when isolation is none (%s setup)", async (setup) => {
    const { records, tests } = await runFixture("effect", {
      env: { DEVNET_FIXTURE_ISOLATION: "none", DEVNET_FIXTURE_SETUP: setup }
    })

    assert.deepStrictEqual(tests.map((test) => test.state), ["pass", "pass", "pass", "fail"])
    assert.strictEqual(records.find((entry) => entry.test === "effect-reads")!.holder, "3")
  })

  it("runs the tests one at a time under sequence.concurrent", async () => {
    const { records, tests } = await runFixture("effect", { env: { DEVNET_FIXTURE_CONCURRENT: "1" } })

    assert.deepStrictEqual(tests.map((test) => test.state), ["pass", "pass", "pass", "fail"])
    assert.strictEqual(records.find((entry) => entry.test === "effect-reads")!.holder, "0")
  })
})

describe("aa under the plugin", () => {
  it("shares the main process's bundler and paymaster, whose policies end with each test", async () => {
    const { records, tests } = await runFixture("aa")
    const record = (name: string) => records.find((entry) => entry.test === name)!

    assert.deepStrictEqual(tests.map((test) => test.state), ["pass", "pass"])
    assert.include(record("refused").refused, "devnet")
    assert.isTrue(record("sponsored").success)
  })
})

describe("devnetTest and the test's signal", () => {
  it("aborts a timed-out test's pending devnet call with the test's abort reason", async () => {
    const { records, tests } = await runFixture("abort")
    const record = (name: string) => records.find((entry) => entry.test === name)!

    assert.deepStrictEqual(tests.map((test) => test.state), ["fail", "pass"])
    assert.include(tests[0]!.errors[0], "timed out")
    assert.include(record("aborted").outcome, "timed out")
    assert.strictEqual(record("next").block, "0")
  })
})
