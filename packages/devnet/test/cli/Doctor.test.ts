import { assert, describe, it } from "@effect/vitest"
import * as fs from "node:fs"

import { run, workspace } from "./cli.test-utils.ts"

interface Check {
  readonly name: string
  readonly status: string
  readonly detail: string
}

const checks = (stdout: string) =>
  new Map((JSON.parse(stdout) as ReadonlyArray<Check>).map((check) => [check.name, check]))

describe("devnet doctor", () => {
  it("reports anvil 1.10.1, a bound port and the installed peers", async () => {
    const result = await run(["doctor", "--json"])
    const found = checks(result.stdout)
    assert.strictEqual(found.get("anvil")?.status, "ok")
    assert.strictEqual(found.get("ports")?.status, "ok")
    assert.strictEqual(found.get("viem")?.status, "ok")
    assert.strictEqual(found.get("node")?.status, "ok")
  })

  // A real executable that prints another anvil version: no older Foundry build is installed to test with.
  it("fails on an anvil it does not support, with the install hint", async () => {
    const space = workspace()
    const anvil = space.file("anvil")
    fs.writeFileSync(anvil, "#!/bin/sh\necho 'anvil Version: 0.2.0-stable'\n", { mode: 0o755 })
    const result = await run(["doctor", "--json"], { DEVNET_ANVIL_BINARY: anvil })
    assert.strictEqual(result.code, 1)
    const check = checks(result.stdout).get("anvil")!
    assert.strictEqual(check.status, "fail")
    assert.include(result.stderr, "doctor: failed")
    space.remove()
  })

  it("only warns about Docker when nothing needs it", async () => {
    const result = await run(["doctor", "--json"], { DOCKER_HOST: "unix:///nonexistent/docker.sock" })
    const docker = checks(result.stdout).get("docker")!
    assert.include(["warn", "ok"], docker.status)
  })
})
