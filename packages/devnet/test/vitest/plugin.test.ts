import { assert, describe, it } from "@effect/vitest"
import * as Fs from "node:fs"
import * as Os from "node:os"
import * as Path from "node:path"

import { runFixture } from "./fixtures.test-utils.ts"

describe("devnet vite plugin", () => {
  it("starts the slots before the workers, caps the workers to them, and keeps the user's global setup", async () => {
    const logs = Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-basic-"))
    const { records, tests } = await runFixture("basic", { maxWorkers: 3, env: { DEVNET_FIXTURE_LOGS: logs } })
    // A run whose tests all passed leaves no slot logs behind.
    const slotLogs = Fs.readdirSync(logs, { recursive: true }).map(String).filter((file) => file.endsWith(".log"))
    Fs.rmSync(logs, { recursive: true, force: true })

    assert.deepStrictEqual(tests.map((test) => test.state), ["pass", "pass", "pass"])
    assert.deepStrictEqual(records.map(({ slots, user }) => ({ slots, user })), [
      { slots: 2, user: "kept" },
      { slots: 2, user: "kept" },
      { slots: 2, user: "kept" }
    ])
    assert.includeMembers(["1", "2"], records.map((record) => record.poolId))
    const urls = records[0]!.rpcUrls as ReadonlyArray<string>
    assert.notStrictEqual(urls[0], urls[1])
    assert.deepStrictEqual(slotLogs, [])
  })

  it("loads a declaration that reads files by URL in a jsdom project", async () => {
    const { records, tests } = await runFixture("jsdom")

    assert.deepStrictEqual(tests.map((test) => test.state), ["pass"])
    assert.deepStrictEqual(records, [{ test: "jsdom", window: "object", chainId: 4343 }])
  })

  it("works from an explicit global setup with setupDevnet", async () => {
    const { records, tests } = await runFixture("explicit")

    assert.deepStrictEqual(tests.map((test) => test.state), ["pass"])
    assert.strictEqual(records[0]!.slots, 1)
    assert.strictEqual(records[0]!.poolId, "1")
  })

  it("reports why a slot failed to start, with the process's output, and keeps it in the slot log", async () => {
    const logs = Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-crash-"))
    try {
      const { tests, unhandled } = await runFixture("failing", {
        env: { DEVNET_FIXTURE_CONFIG: "./crash.ts", DEVNET_FIXTURE_LOGS: logs }
      })
      const logFile = Fs.readdirSync(logs, { recursive: true }).map(String).find((file) => file.endsWith(".log"))

      assert.lengthOf(tests, 0)
      assert.include(unhandled[0], "module \"crash\" failed during start")
      assert.include(unhandled[0], "caused by: crasher")
      assert.include(unhandled[0], "FastifyError: logger options only accepts a configuration object")
      assert.isDefined(logFile)
      assert.include(unhandled[0], `slot logs: ${Path.dirname(Path.join(logs, logFile!))}`)
      assert.include(Fs.readFileSync(Path.join(logs, logFile!), "utf8"), "FastifyError: logger options")
    } finally {
      Fs.rmSync(logs, { recursive: true, force: true })
    }
  })

  it("names each slot still starting when startup times out, and what it waits on", async () => {
    const logs = Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-stall-"))
    try {
      const { tests, unhandled } = await runFixture("failing", {
        maxWorkers: 2,
        env: {
          DEVNET_FIXTURE_CONFIG: "./stall.ts",
          DEVNET_FIXTURE_SLOTS: "2",
          DEVNET_FIXTURE_TIMEOUT: "1000",
          DEVNET_FIXTURE_LOGS: logs
        }
      })

      assert.lengthOf(tests, 0)
      assert.include(unhandled[0], "the devnet slots did not start within 1000 ms")
      assert.match(unhandled[0]!, /slot 1: waiting on [^\n]*module:stall/)
      assert.match(unhandled[0]!, /slot 2: waiting on [^\n]*module:stall/)
    } finally {
      Fs.rmSync(logs, { recursive: true, force: true })
    }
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
    assert.strictEqual(record("writes").funded, "100000000000000000000")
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
