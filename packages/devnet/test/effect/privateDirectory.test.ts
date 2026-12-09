import { assert, describe, it } from "@effect/vitest"
import { ensurePrivateDirectory } from "devnet/effect/internal/privateDirectory"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), "devnet-private-"))

describe("private directories", () => {
  it("creates a directory only its user can enter", () => {
    const root = scratch()
    const directory = ensurePrivateDirectory(path.join(root, "data"))
    assert.strictEqual(fs.statSync(directory).mode & 0o777, 0o700)
    fs.rmSync(root, { recursive: true })
  })

  it("tightens a directory of ours that others can read", () => {
    const root = scratch()
    const directory = path.join(root, "loose")
    fs.mkdirSync(directory, { mode: 0o755 })
    fs.chmodSync(directory, 0o777)
    ensurePrivateDirectory(directory)
    assert.strictEqual(fs.statSync(directory).mode & 0o777, 0o700)
    fs.rmSync(root, { recursive: true })
  })

  it("refuses a symlink in its place", () => {
    const root = scratch()
    fs.mkdirSync(path.join(root, "elsewhere"))
    fs.symlinkSync(path.join(root, "elsewhere"), path.join(root, "link"))
    assert.throws(() => ensurePrivateDirectory(path.join(root, "link")), /is not a directory/)
    fs.rmSync(root, { recursive: true })
  })
})
