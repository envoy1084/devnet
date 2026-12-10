import { assert, describe, it } from "@effect/vitest"
import { preflight } from "devnet/effect/internal/alto/preflight"
import { altoPatches } from "devnet/internal/alto/patches"
import * as Effect from "effect/Effect"
import { execFileSync } from "node:child_process"
import * as Fs from "node:fs"
import * as Os from "node:os"
import * as Path from "node:path"
import { pathToFileURL } from "node:url"

// A project with its own copy of the files preflight reads, to break one on purpose.
const copyOf = (root: string, change: (directory: string) => void) => {
  const project = Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-alto-"))
  const target = Path.join(project, "node_modules", "@pimlico", "alto")
  for (const file of ["package.json", ...altoPatches.map((patch) => patch.file)]) {
    Fs.mkdirSync(Path.dirname(Path.join(target, file)), { recursive: true })
    Fs.copyFileSync(Path.join(root, file), Path.join(target, file))
  }
  change(target)
  return project
}

describe("Alto patches", () => {
  it.effect("verify against the installed @pimlico/alto 0.0.21", () =>
    Effect.gen(function*() {
      const install = yield* preflight()

      assert.strictEqual(install.root, Fs.realpathSync(install.root))
      assert.isTrue(Fs.existsSync(install.entry))
      assert.isTrue(Fs.existsSync(install.hooks))
      assert.sameMembers(
        [...new Set(altoPatches.flatMap((patch) => patch.hunks.map((hunk) => hunk.patch)))],
        ["safe-mode-anvil", "chain-time", "full-reset", "bind-localhost"]
      )
    }))

  it.effect("fail with PatchFailed for a modified file, and VersionUnsupported for another version", () =>
    Effect.gen(function*() {
      const { root } = yield* preflight()
      const file = altoPatches[0]!.file
      const modified = copyOf(root, (target) => Fs.appendFileSync(Path.join(target, file), "\n// changed\n"))
      const other = copyOf(root, (target) => {
        const manifest = JSON.parse(Fs.readFileSync(Path.join(target, "package.json"), "utf8"))
        Fs.writeFileSync(Path.join(target, "package.json"), JSON.stringify({ ...manifest, version: "0.0.22" }))
      })
      try {
        const patchFailed = yield* Effect.flip(preflight(modified))
        const versionFailed = yield* Effect.flip(preflight(other))

        assert.strictEqual(patchFailed.reason._tag, "PatchFailed")
        assert.deepInclude(patchFailed.reason, { file, expected: altoPatches[0]!.before })
        assert.include(patchFailed.message, "pnpm add -D @pimlico/alto@0.0.21")
        assert.deepInclude(versionFailed.reason, { _tag: "VersionUnsupported", version: "0.0.22", required: "0.0.21" })
      } finally {
        Fs.rmSync(modified, { recursive: true, force: true })
        Fs.rmSync(other, { recursive: true, force: true })
      }
    }))

  it.effect("fail with VersionUnsupported when the project overrides Alto's fastify to another major", () =>
    Effect.gen(function*() {
      const { root } = yield* preflight()
      const project = copyOf(root, () => undefined)
      const installed = { fastify: "5.12.8", "@fastify/cors": "8.4.2", "@fastify/websocket": "10.0.1" }
      for (const [name, version] of Object.entries(installed)) {
        const directory = Path.join(project, "node_modules", name)
        Fs.mkdirSync(directory, { recursive: true })
        Fs.writeFileSync(Path.join(directory, "package.json"), JSON.stringify({ name, version }))
      }
      try {
        const error = yield* Effect.flip(preflight(project))

        assert.deepInclude(error.reason, { _tag: "VersionUnsupported", binary: "fastify", version: "5.12.8" })
        assert.include(error.message, "\"@pimlico/alto>fastify\"")
      } finally {
        Fs.rmSync(project, { recursive: true, force: true })
      }
    }))

  it.effect("serve the patched files to a real Alto process through the load hooks", () =>
    Effect.gen(function*() {
      const install = yield* preflight()
      const module = (file: string) => pathToFileURL(Path.join(install.root, file)).href
      const script = `
        const cache = (await import(${JSON.stringify(module("esm/receiptCache/createMemoryReceiptCache.js"))}))
          .createMemoryReceiptCache(1000)
        await import(${JSON.stringify(module("esm/rpc/validation/SafeValidator.js"))})
        console.log(JSON.stringify({ clear: typeof cache.clear, hooks: typeof globalThis.__devnetAlto?.now }))
      `
      const output = execFileSync(process.execPath, ["--import", install.hooks, "--input-type=module", "-e", script], {
        env: { ...process.env, DEVNET_ALTO_ROOT: install.root },
        encoding: "utf8"
      })

      assert.deepStrictEqual(JSON.parse(output.trim().split("\n").at(-1)!), { clear: "function", hooks: "function" })
    }))
})
