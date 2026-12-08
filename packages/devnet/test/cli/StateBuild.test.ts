import { afterAll, assert, describe, it } from "@effect/vitest"

import { config, run, workspace } from "./cli.test-utils.ts"

interface Report {
  readonly layers: ReadonlyArray<{ readonly module: string; readonly chain: string; readonly status: string }>
}

const space = workspace()
const build = (...flags: ReadonlyArray<string>) =>
  run(["state", "build", config("module"), "--out", space.file("cache"), ...flags], space.env)
const statuses = (stdout: string) => (JSON.parse(stdout) as Report).layers.map((layer) => layer.status)

// One cache, in order: built, reused, checked, found stale, rebuilt.
describe("devnet state build", () => {
  afterAll(() => space.remove())

  it("builds each setup module's layer", async () => {
    const first = await build("--json")
    assert.strictEqual(first.code, 0, first.stderr)
    assert.deepStrictEqual(
      (JSON.parse(first.stdout) as Report).layers.map((layer) => [layer.module, layer.chain, layer.status]),
      [["tokens", "l1", "built"]]
    )
  })

  it("reuses a cached layer", async () => {
    assert.deepStrictEqual(statuses((await build("--json")).stdout), ["cached"])
  })

  it("passes --check while every layer is valid", async () => {
    const checked = await build("--check")
    assert.strictEqual(checked.code, 0, checked.stderr)
  })

  it("fails --check when a module option changed", async () => {
    const stale = await build("--check", "--export", "changed")
    assert.strictEqual(stale.code, 1)
    assert.include(stale.stderr, `module "tokens" on chain "l1"`)
    assert.include(stale.stderr, "state build --check: failed")
  })

  it("builds again with --force", async () => {
    assert.deepStrictEqual(statuses((await build("--force", "--json")).stdout), ["built"])
  })
})
