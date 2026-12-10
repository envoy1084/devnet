/**
 * Finding the user's `@pimlico/alto` and checking, before it starts, that every file devnet patches is the pinned
 * one and that its fastify family is the major it declares: a mismatch is a typed error here instead of a crash
 * inside Alto.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Crypto from "node:crypto"
import * as Fs from "node:fs"
import { createRequire } from "node:module"
import * as Path from "node:path"
import { fileURLToPath } from "node:url"

import { altoPatches, altoVersion } from "../../../internal/alto/patches.ts"
import * as DevnetError from "../../DevnetError.ts"

/**
 * An Alto installation devnet can start: its package root (real path), its CLI entry and the hooks module.
 *
 * @internal
 */
export interface AltoInstall {
  readonly root: string
  readonly entry: string
  readonly hooks: string
}

const install = `pnpm add -D @pimlico/alto@${altoVersion}`

const fail = (reason: DevnetError.DevnetError["reason"]) =>
  new DevnetError.DevnetError({ module: "Alto", method: "start", reason })

// `@pimlico/alto` does not export its package.json, so its directory is found on the resolution paths.
const candidates = (cwd: string): ReadonlyArray<string> =>
  [
    ...(createRequire(Path.join(cwd, "package.json")).resolve.paths("@pimlico/alto") ?? []),
    ...(createRequire(import.meta.url).resolve.paths("@pimlico/alto") ?? [])
  ].map((directory) => Path.join(directory, "@pimlico", "alto"))

const sha256 = (text: string) => Crypto.createHash("sha256").update(text).digest("hex")

// The hooks module next to the patch data: `hooks.ts` from source, `hooks.js` from dist.
const hooksFile = fileURLToPath(
  new URL(`../../../internal/alto/hooks${import.meta.url.slice(-3)}`, import.meta.url)
)

// The dependencies whose next major Alto 0.0.21 does not run on: projects override them to fix security alerts, and
// Alto then crashes at start ("logger options only accepts a configuration object" from fastify 5).
const runtimeDependencies = ["fastify", "@fastify/cors", "@fastify/websocket"] as const

const majorOf = (version: string) => /\d+/.exec(version)?.[0]

// Checks each runtime dependency where Node resolves it from Alto's real path, against the range Alto declares.
const checkDependencies = Effect.fnUntraced(function*(root: string, declared: Readonly<Record<string, string>>) {
  const lookup = createRequire(Path.join(root, "package.json"))
  for (const name of runtimeDependencies) {
    const required = declared[name]!
    const searched = (lookup.resolve.paths(name) ?? []).map((directory) => Path.join(directory, name))
    const found = searched.find((directory) => Fs.existsSync(Path.join(directory, "package.json")))
    if (found === undefined) {
      return yield* fail(
        new DevnetError.BinaryNotFound({ binary: name, searched, hint: `reinstall Alto (${install})` })
      )
    }
    const { version } = JSON.parse(Fs.readFileSync(Path.join(found, "package.json"), "utf8")) as {
      readonly version: string
    }
    if (majorOf(version) !== majorOf(required)) {
      return yield* fail(
        new DevnetError.VersionUnsupported({
          binary: name,
          version,
          required,
          hint: `Alto ${altoVersion} runs on this range only; remove your override of @pimlico/alto's ${name} ` +
            `("@pimlico/alto>${name}" in pnpm.overrides) and reinstall`
        })
      )
    }
  }
})

/**
 * Resolves Alto from `cwd` (the user's project) or from devnet's own location, and verifies its version, every
 * patched file and the major of its fastify family.
 *
 * @internal
 */
export const preflight = (cwd: string = process.cwd()): Effect.Effect<AltoInstall, DevnetError.DevnetError> =>
  Effect.gen(function*() {
    const searched = [...new Set(candidates(cwd))]
    const found = searched.find((directory) => Fs.existsSync(Path.join(directory, "package.json")))
    if (found === undefined) {
      return yield* fail(new DevnetError.BinaryNotFound({ binary: "@pimlico/alto", searched, hint: install }))
    }
    const root = Fs.realpathSync(found)
    const { dependencies, version } = JSON.parse(Fs.readFileSync(Path.join(root, "package.json"), "utf8")) as {
      readonly version: string
      readonly dependencies: Readonly<Record<string, string>>
    }
    if (version !== altoVersion) {
      return yield* fail(
        new DevnetError.VersionUnsupported({ binary: "@pimlico/alto", version, required: altoVersion, hint: install })
      )
    }
    for (const patch of altoPatches) {
      const source = Fs.readFileSync(Path.join(root, patch.file), "utf8")
      const before = sha256(source)
      const mismatch = (expected: string, actual: string) =>
        fail(
          new DevnetError.PatchFailed({
            target: "@pimlico/alto",
            version,
            file: patch.file,
            expected,
            actual,
            hint: `reinstall it (${install}); devnet patches the published files only`
          })
        )
      if (before !== patch.before) return yield* mismatch(patch.before, before)
      let patched = source
      for (const hunk of patch.hunks) {
        if (patched.split(hunk.find).length !== 2) return yield* mismatch(patch.after, `(a ${hunk.patch} hunk)`)
        patched = patched.replace(hunk.find, () => hunk.replace)
      }
      const after = sha256(patched)
      if (after !== patch.after) return yield* mismatch(patch.after, after)
    }
    yield* checkDependencies(root, dependencies)
    return { root, entry: Path.join(root, "esm", "cli", "alto.js"), hooks: hooksFile }
  })
