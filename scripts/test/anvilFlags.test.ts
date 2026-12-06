import * as NodeServices from "@effect/platform-node/NodeServices"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Path } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { compare, draft, sources } from "../commands/anvilFlags.ts"

const root = process.cwd()
const services = Layer.mergeAll(NodeServices.layer)

// The captured help of the real anvil 1.10.1 binary, and the table and parser it is checked with.
const setup = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const help = yield* fs.readFileString(path.join(root, "scripts/test/fixtures/anvil-1.10.1-markdown-help.md"))
  return { help, ...(yield* sources(root)) }
})

const edit = (help: string, from: string, to: string) => {
  assert.include(help, from)
  return help.replace(from, to)
}

describe("anvil-flags", () => {
  it.effect("the captured anvil 1.10.1 help matches the table", () =>
    Effect.gen(function*() {
      const { anvilFlags, help, parse } = yield* setup

      const parsed = parse(help)

      assert.strictEqual(parsed.version, "1.10.1")
      assert.strictEqual(parsed.flags.length, 77)
      assert.deepStrictEqual(compare(anvilFlags, parsed), [])
    }).pipe(Effect.provide(services)))

  it.effect("reports each kind of drift as one line", () =>
    Effect.gen(function*() {
      const { anvilFlags, help, parse } = yield* setup
      let drifted = edit(help, "* `--no-bal` —", "* `--no-balance` —")
      drifted = edit(drifted, "[alias: `jobs`]", "[alias: `workers`]")
      drifted = edit(
        drifted,
        "Possible values: `ethereum`, `base`, `optimism`, `tempo`, `monad`",
        "Possible values: `ethereum`, `tempo`"
      )
      drifted = edit(drifted, "Default value: `8545`", "Default value: `8546`")
      drifted = edit(drifted, "**Version:** `1.10.1", "**Version:** `1.11.0")

      const problems = compare(anvilFlags, parse(drifted))

      assert.deepStrictEqual(problems, [
        "version: the table is for anvil 1.10.1, the binary is 1.11.0",
        "--port: default value is 8546, the table says 8545",
        "--threads: aliases are --workers, the table says --jobs",
        "--no-bal: in the table, not in anvil --markdown-help",
        "--network: possible values are ethereum, tempo, the table says ethereum, base, optimism, tempo, monad",
        "--no-balance: in anvil --markdown-help, not in the table"
      ])
    }).pipe(Effect.provide(services)))

  it.effect("draft prints an entry for a flag the table lacks", () =>
    Effect.gen(function*() {
      const { anvilFlags, help, parse } = yield* setup
      const added = edit(
        help,
        "* `--cache-path <PATH>`",
        "* `-x`, `--experimental <MODE>` [alias: `exp`] — New\n\n  Default value: `on`\n* `--cache-path <PATH>`"
      )

      assert.strictEqual(
        draft(anvilFlags, parse(added)),
        `flag("--experimental", "TODO.field", "Server options", "value", { short: "-x", aliases: ["--exp"], default: "on" }),`
      )
    }).pipe(Effect.provide(services)))

  it.live("the installed anvil matches the table", () =>
    Effect.gen(function*() {
      const { anvilFlags, parse } = yield* sources(root)
      const binary = process.env["DEVNET_ANVIL_BINARY"] ?? "anvil"

      const help = yield* ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
        spawner.string(ChildProcess.make(binary, ["--markdown-help"]))
      )

      assert.deepStrictEqual(compare(anvilFlags, parse(help)), [])
    }).pipe(Effect.provide(services)))
})
