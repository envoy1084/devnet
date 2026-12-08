import { afterAll, assert, describe, it } from "@effect/vitest"

import { config, run, start, workspace } from "./cli.test-utils.ts"

interface Report {
  readonly processes: { readonly killed: ReadonlyArray<{ readonly pid: number }> }
}

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const space = workspace()
const listOrphans = async () => {
  const listed = await run(["sweep", "--dry-run", "--no-docker", "--json"], space.env)
  assert.strictEqual(listed.code, 0, listed.stderr)
  return (JSON.parse(listed.stdout) as Report).processes.killed.map((entry) => entry.pid)
}

// In order: a `devnet up` killed with SIGKILL leaves its anvils behind; sweep finds them, then stops them.
describe("devnet sweep", () => {
  afterAll(() => space.remove())

  it("lists the anvils a killed devnet up left behind, without stopping them", async () => {
    const up = start(
      ["up", config("devnet"), "--manifest", space.file("manifest.json"), "--env-path", space.file(".env")],
      /Press Ctrl-C/,
      space.env
    )
    await up.ready
    // SIGKILL skips every cleanup: the anvils outlive their owner, with their pid files.
    up.child.kill("SIGKILL")
    await up.exited
    assert.lengthOf(await listOrphans(), 2)
  })

  it("stops them", async () => {
    const orphans = await listOrphans()
    const swept = await run(["sweep", "--no-docker"], space.env)
    assert.strictEqual(swept.code, 0, swept.stderr)
    assert.deepStrictEqual(orphans.filter(isAlive), [])
    assert.deepStrictEqual(await listOrphans(), [])
  })
})
