// Checks the attachments spec from the runner's side, where a test's final attachments are visible: a "[report]"
// test must carry a devnet report with the wallet log and the decoded revert, a "[no report]" test none. A
// violation fails the run.
import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter"

export default class AttachmentsReporter implements Reporter {
  readonly problems: Array<string> = []

  onTestEnd(test: TestCase, result: TestResult): void {
    const report = result.attachments.find((attachment) => attachment.name === "devnet")
    const body = report?.body?.toString("utf8") ?? ""
    if (test.title.startsWith("[report]")) {
      for (const expected of ["devnet report", "wallet requests:", "execution reverted: nope"]) {
        if (!body.includes(expected)) this.problems.push(`"${test.title}": the report lacks "${expected}"`)
      }
    }
    if (test.title.startsWith("[no report]") && report !== undefined) {
      this.problems.push(`"${test.title}": a passing test has a devnet report`)
    }
  }

  async onEnd(): Promise<{ status: FullResult["status"] } | undefined> {
    if (this.problems.length === 0) return undefined
    for (const problem of this.problems) process.stderr.write(`attachments: ${problem}\n`)
    return { status: "failed" }
  }

  printsToStdio(): boolean {
    return false
  }
}
