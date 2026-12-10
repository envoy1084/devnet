import { assert, describe, it } from "@effect/vitest"

import { runFixture } from "./fixtures.test-utils.ts"

describe("devnetTest fixtures", () => {
  it("isolates tests, funds an account per test, refuses concurrency and gives isolated files their own devnet", async () => {
    const { records, tests } = await runFixture("isolation")
    const byTest = (name: string) => records.find((record) => record.test === name)!
    const state = (name: string) => tests.find((test) => test.name === name)

    assert.strictEqual(state("writes")?.state, "pass")
    assert.strictEqual(state("reads")?.state, "pass")
    assert.strictEqual(byTest("reads").holder, "0")
    assert.notStrictEqual(byTest("writes").account, byTest("reads").account)
    assert.strictEqual(byTest("writes").funded, "100000000000000000000")
    assert.strictEqual(byTest("writes").block, "0")

    const concurrent = [state("concurrent one"), state("concurrent two")]
    assert.isTrue(concurrent.every((test) => test?.state === "fail"))
    assert.include(concurrent[0]!.errors[0], "one at a time")

    assert.strictEqual(state("nests isolate and reset inside a slot")?.state, "pass")
    assert.deepInclude(byTest("nested"), { afterInner: "0", afterReset: "0" })
    assert.strictEqual(state("snapshots and reverts one chain inside a slot")?.state, "pass")
    assert.strictEqual(byTest("chain").reverted, "0")
    assert.strictEqual(byTest("none").kept, "7")
    assert.strictEqual(state("gets a devnet of its own")?.state, "pass")
    assert.notStrictEqual(byTest("private").rpcUrl, byTest("private").slotUrl)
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
