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

// In order: a `devnet up` killed with SIGKILL leaves its anvils behind; sweep finds them, then stops them. Each test
// runs as few CLI processes as it can: on a slow runner each one costs over a second to start.
let orphans: ReadonlyArray<number> = []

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
    orphans = await listOrphans()
    assert.lengthOf(orphans, 2)
  })

  it("stops them", async () => {
    const swept = await run(["sweep", "--no-docker"], space.env)
    assert.strictEqual(swept.code, 0, swept.stderr)
    // An orphan whose log pipe closed may exit on its own first: the sweep then only removes its pid file.
    assert.match(swept.stdout, /processes: stopped [12], removed [01] stale/)
    assert.deepStrictEqual(orphans.filter(isAlive), [])
  })
})
