import { assert, describe, it } from "@effect/vitest"
import { buildReport, cursorOf } from "devnet/internal/testing/attachments"
import { createRpcLog } from "devnet/viem"
import * as Fs from "node:fs"
import * as Os from "node:os"
import * as Path from "node:path"

import { runFixture } from "./fixtures.test-utils.ts"

describe("failure reports", () => {
  it("annotate failing bodies, write hook failures and timeouts to a file, leave passing tests alone, and keep the slot log", async () => {
    const logs = Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-reports-"))
    try {
      const { tests } = await runFixture("failing", { env: { DEVNET_FIXTURE_LOGS: logs } })
      const test = (name: string) => tests.find((entry) => entry.name === name)!
      const report = (name: string) =>
        test(name).annotations.find((annotation) => annotation.type === "devnet")?.message

      const reverted = report("reverts with a custom error")
      assert.strictEqual(test("reverts with a custom error").state, "fail")
      assert.include(reverted, "revert (l1): Errors.Insufficient(\"3\", \"4\")")
      assert.include(reverted, "trace (deepest reverting frame):")
      assert.include(reverted, "rpc (l1):")
      assert.include(reverted, "eth_sendRawTransaction")
      assert.include(reverted, "logs since the test began:")
      assert.include(report("throws a plain error"), "devnet report")
      assert.include(report("fails in a .for body 1"), "devnet report")
      assert.isUndefined(report("passes"))
      assert.isUndefined(report("fails without a report"))
      assert.strictEqual(test("fails without a report").state, "fail")

      const files = Fs.readdirSync(Path.join(logs, "reports"), { recursive: true }).map(String)
      const reportFile = (suffix: string) =>
        Fs.readFileSync(Path.join(logs, "reports", files.find((file) => file.endsWith(suffix))!), "utf8")
      assert.isTrue(files.some((file) => file.endsWith("fails_after_its_body.log")))
      assert.isFalse(files.some((file) => file.includes("passes")))

      // Vitest refuses annotations once a test timed out, so a timeout's report goes to a file too.
      assert.strictEqual(test("times out while a devnet call waits").state, "fail")
      assert.include(reportFile("times_out_while_a_devnet_call_waits.log"), "eth_blockNumber")
      assert.strictEqual(test("times out in an effect").state, "fail")
      assert.include(reportFile("times_out_in_an_effect.log"), "eth_blockNumber")

      // A run with a failed test keeps the slot logs, for what the reports' tails cut off.
      const slotLog = Fs.readdirSync(logs, { recursive: true }).map(String).find((file) => file.endsWith("slot-1.log"))
      assert.isDefined(slotLog)
      assert.include(Fs.readFileSync(Path.join(logs, slotLog!), "utf8"), "[l1/anvil] eth_blockNumber")
    } finally {
      Fs.rmSync(logs, { recursive: true, force: true })
    }
  })

  it("keeps only what came after the cursor, bounded, with remote URLs reduced to their host", async () => {
    const directory = Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-cursor-"))
    try {
      const logFile = Path.join(directory, "slot.log")
      Fs.writeFileSync(logFile, "[l1/anvil] before the test\n")
      const rpcLog = createRpcLog()
      rpcLog.start("eth_chainId", [])("ok")
      const chain = { name: "l1", client: {} as never, transport: { rpcLog } }
      const cursor = cursorOf([chain], logFile)
      Fs.appendFileSync(logFile, "[l1/anvil] fork https://eth.example.com/v2/abcdefghijklmnop ready\n")
      for (let index = 0; index < 60; index++) rpcLog.start("eth_blockNumber", [])("ok")

      const text = await buildReport({ error: new Error("x"), chains: [chain], cursor, logFile })

      assert.notInclude(text, "before the test")
      assert.notInclude(text, "abcdefghijklmnop")
      assert.include(text, "https://eth.example.com")
      assert.notInclude(text, "eth_chainId")
      assert.include(text, "… 10 earlier line(s)")
    } finally {
      Fs.rmSync(directory, { recursive: true, force: true })
    }
  })

  it("tails each process's lines on its own, so a chatty node leaves the bundler's lines in", async () => {
    const directory = Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-sources-"))
    try {
      const logFile = Path.join(directory, "slot.log")
      const chain = { name: "l1", client: {} as never, transport: { rpcLog: createRpcLog() } }
      const cursor = cursorOf([chain], logFile)
      Fs.writeFileSync(logFile, `[l1/alto-0.7] bundle reverted\n${"[l1/anvil] eth_getLogs\n".repeat(300)}`)

      const text = await buildReport({ error: new Error("x"), chains: [chain], cursor, logFile })

      assert.include(text, "[l1/alto-0.7] bundle reverted")
      assert.include(text, "… 100 earlier line(s)")
    } finally {
      Fs.rmSync(directory, { recursive: true, force: true })
    }
  })
})
