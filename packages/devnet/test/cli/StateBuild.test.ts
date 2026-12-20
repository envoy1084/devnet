import { afterAll, assert, describe, it } from "@effect/vitest"
import { differingFiles } from "devnet/cli/internal/stateBuild"
import * as fs from "node:fs"

import { config, run, workspace } from "./cli.test-utils.ts"

interface Report {
  readonly exports: ReadonlyArray<string>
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

  it("builds several exports in one run, and --force keeps every export's layers", async () => {
    const both = await build("--force", "--export", "default,changed", "--json")
    assert.strictEqual(both.code, 0, both.stderr)
    const report = JSON.parse(both.stdout) as Report
    assert.deepStrictEqual(report.exports, ["default", "changed"])
    assert.deepStrictEqual(report.layers.map((layer) => layer.status), ["built", "built"])

    const checked = await build("--check", "--export", "default,changed")
    assert.strictEqual(checked.code, 0, checked.stderr)
  })

  it("passes --determinism when two builds give the same bytes", async () => {
    const twice = await build("--determinism", "--export", "default,changed")
    assert.strictEqual(twice.code, 0, twice.stderr)
    assert.include(twice.stdout, "two builds match (2 layers)")
  })

  it("rejects --determinism with --check or --force", async () => {
    const rejected = await build("--determinism", "--force")
    assert.strictEqual(rejected.code, 1)
    assert.include(rejected.stderr, "--check, --force and --determinism exclude each other")
  })
})

describe("differingFiles", () => {
  const files = workspace()
  afterAll(() => files.remove())

  it("names the files only one directory holds or whose bytes differ", () => {
    const write = (path: string, text: string) => {
      fs.mkdirSync(files.file(path.split("/").slice(0, -1).join("/")), { recursive: true })
      fs.writeFileSync(files.file(path), text)
    }
    write("a/layer/same.json", "1")
    write("b/layer/same.json", "1")
    write("a/layer/changed.json", "1")
    write("b/layer/changed.json", "2")
    write("a/layer/left.json", "1")
    write("b/other/right.json", "1")

    assert.deepStrictEqual(differingFiles(files.file("a"), files.file("b")), [
      "layer/changed.json",
      "layer/left.json",
      "other/right.json"
    ])
  })
})
