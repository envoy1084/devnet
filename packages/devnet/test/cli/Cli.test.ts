import { assert, describe, it } from "@effect/vitest"
import { createRequire } from "node:module"

import { config, run } from "./cli.test-utils.ts"

const { version } = createRequire(import.meta.url)("../../package.json") as { readonly version: string }

describe("devnet cli", () => {
  it("prints its version and lists every command, without anvil", async () => {
    const printed = await run(["--version"])
    assert.include(printed.stdout, version)

    const help = await run(["--help"], { PATH: "/nonexistent", DEVNET_ANVIL_BINARY: "/nonexistent/anvil" })
    assert.strictEqual(help.code, 0)
    const commands = ["up", "state", "capture", "bundler", "doctor", "sweep"]
    assert.deepStrictEqual(commands.filter((command) => !help.stdout.includes(command)), [])
  })

  it("exits 2 on a usage error", async () => {
    const unknown = await run(["launch"])
    assert.strictEqual(unknown.code, 2)
  })

  it("names the exports of a config whose export is not a devnet", async () => {
    const result = await run(["state", "build", config("devnet"), "--export", "notADevnet"])
    assert.strictEqual(result.code, 1)
    assert.include(result.stderr, `export "notADevnet" is not a devnet declaration`)
    assert.include(result.stderr, "exports: default, notADevnet")
  })

  it("explains TypeScript-only syntax in a config", async () => {
    const result = await run(["state", "build", config("enum")])
    assert.strictEqual(result.code, 1)
    assert.include(result.stderr, "could not be imported")
    assert.include(result.stderr, "compile the config, or run the CLI with Bun or tsx")
  })

  it("fails on a config that does not exist", async () => {
    const result = await run(["state", "build", "missing.config.ts"])
    assert.strictEqual(result.code, 1)
    assert.include(result.stderr, "missing.config.ts: does not exist")
  })
})
