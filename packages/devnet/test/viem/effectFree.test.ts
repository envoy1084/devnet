import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Stream from "effect/Stream"
import * as path from "node:path"

import { provideNode } from "../processes.test-utils.ts"

const packageRoot = path.join(import.meta.dirname, "..", "..")

// Fails the import of anything from Effect, so loading the entry point proves it never reaches Effect.
const refuseEffect = `data:text/javascript,${
  encodeURIComponent(`
import { registerHooks } from "node:module"
registerHooks({
  resolve(specifier, context, next) {
    if (/^(effect|@effect\\/)/.test(specifier)) throw new Error("loaded " + specifier)
    return next(specifier, context)
  }
})
`)
}`

// `DEVNET_TEST_DIST=1` checks the built entry points (after `pnpm build`) instead of the sources.
const entryOf = (name: string, built: string) =>
  globalThis.process.env["DEVNET_TEST_DIST"] === "1" ? path.join(packageRoot, "dist", built) : `devnet/${name}`

const entries = [["viem", "viem/index.js"], ["artifacts", "artifacts.js"], ["assert", "assert.js"]] as const

describe("Effect-free entry points", () => {
  for (const [name, built] of entries) {
    const entry = entryOf(name, built)
    it.live(`devnet/${name} loads without Effect`, () =>
      Effect.gen(function*() {
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const child = yield* spawner.spawn(
          ChildProcess.make(
            globalThis.process.execPath,
            ["--import", refuseEffect, "--input-type=module", "-e", `await import(${JSON.stringify(entry)})`],
            { cwd: packageRoot, forceKillAfter: "1 second" }
          )
        )
        const [stderr, exitCode] = yield* Effect.all(
          [Stream.mkString(Stream.decodeText(child.stderr)), child.exitCode],
          { concurrency: "unbounded" }
        )

        assert.strictEqual(stderr, "")
        assert.strictEqual(exitCode, 0)
      }).pipe(Effect.scoped, provideNode))
  }
})
