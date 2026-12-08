import * as NodeServices from "@effect/platform-node/NodeServices"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Path } from "effect"
import { encodePacked, getContractAddress, keccak256, toHex } from "viem"

import { check, dataProblems, generate } from "../bytecode/pipeline.ts"
import { renderNotices } from "../bytecode/render.ts"
import { type Entry, layout, load } from "../bytecode/sources.ts"
import { Tools } from "../services/Tools.ts"

const root = process.cwd()
const services = Tools.layer.pipe(Layer.provideMerge(NodeServices.layer))

// A temporary copy of what the pipeline reads and writes, so a test can break it.
const copyTree = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const copy = yield* fs.makeTempDirectoryScoped({ prefix: "devnet-bytecode-test-" })
  for (const part of [layout.contracts, layout.fixtures, layout.artifacts, layout.modules, layout.notices]) {
    yield* fs.makeDirectory(path.dirname(path.join(copy, part)), { recursive: true })
    yield* fs.copy(path.join(root, part), path.join(copy, part))
  }
  return { copy, fs, path }
})

const source = { repo: "https://example.com/r", commit: "abc", path: "src/X.sol", copyright: "Copyright (c) X" }

describe("bytecode", () => {
  it.effect("renders the same files on every compile", () =>
    Effect.gen(function*() {
      const first = yield* generate(root)
      const second = yield* generate(root)

      assert.deepStrictEqual([...second.files], [...first.files])
    }).pipe(Effect.provide(services)))

  it.effect("passes on the committed tree", () =>
    Effect.gen(function*() {
      assert.isAbove(yield* check(root), 0)
    }).pipe(Effect.provide(services)))

  it.effect(
    "fails on runtime code that no longer matches its recorded hash",
    () =>
      Effect.scoped(Effect.gen(function*() {
        const { copy, fs, path } = yield* copyTree
        const file = path.join(copy, layout.contracts, "data", "multicall3.json")
        const record = JSON.parse(yield* fs.readFileString(file)) as { runtime: string }
        yield* fs.writeFileString(file, JSON.stringify({ runtime: `${record.runtime.slice(0, -2)}00` }))

        const error = yield* Effect.flip(check(copy))

        assert.strictEqual(error._tag, "CheckFailed")
        assert.include((error as { readonly problems: ReadonlyArray<string> }).problems.join("\n"), "multicall3:")
      })).pipe(Effect.provide(services))
  )

  it.effect("fails on a generated file edited by hand", () =>
    Effect.scoped(Effect.gen(function*() {
      const { copy, fs, path } = yield* copyTree
      const file = path.join(copy, layout.modules, "tokens", "bytecode.ts")
      yield* fs.writeFileString(file, `${yield* fs.readFileString(file)}\n// edited\n`)

      const error = yield* Effect.flip(check(copy))

      assert.deepStrictEqual((error as { readonly problems: ReadonlyArray<string> }).problems, [
        `${layout.modules}/tokens/bytecode.ts: stale; run node scripts/bin.ts bytecode`
      ])
    })).pipe(Effect.provide(services)))

  it.effect("fails on calldata whose CREATE2 address drifted", () =>
    Effect.scoped(Effect.gen(function*() {
      const { copy, fs, path } = yield* copyTree
      const file = path.join(copy, layout.contracts, "data", "entrypoint@0.7.json")
      const record = JSON.parse(yield* fs.readFileString(file)) as { calldata: string }
      // The first byte of the salt.
      yield* fs.writeFileString(file, JSON.stringify({ calldata: `0xff${record.calldata.slice(4)}` }))

      const error = yield* Effect.flip(check(copy))

      assert.include(
        (error as { readonly problems: ReadonlyArray<string> }).problems.join("\n"),
        "entrypoint@0.7: its calldata deploys to"
      )
    })).pipe(Effect.provide(services)))

  it("checks that a CREATE2 entry's calldata deploys where it says", () => {
    const factory = "0x4e59b44847b379578588920ca78fbf26c0b4956c"
    const salt = keccak256(toHex("salt"))
    const initCode = "0x600a600c600039600a6000f3602a60005260206000f3"
    const calldata = encodePacked(["bytes32", "bytes"], [salt, initCode])
    const expected = getContractAddress({ opcode: "CREATE2", from: factory, salt, bytecode: initCode })
    const entry = (expectedAddress: string): Entry => ({
      id: "synthetic",
      export: "synthetic",
      module: "aa",
      license: "MIT",
      source,
      kind: "create2-calldata",
      factory,
      expectedAddress
    })
    const data = new Map([["synthetic", { calldata }]])

    assert.deepStrictEqual(dataProblems([entry(expected)], data), [])
    assert.deepStrictEqual(dataProblems([entry(factory)], data), [
      `synthetic: its calldata deploys to ${expected}, not ${factory}`
    ])
  })

  it.effect("lists every third-party entry in the notices, with its license", () =>
    Effect.gen(function*() {
      const { sources } = yield* load(root)
      const notices = renderNotices(sources)

      for (const entry of sources.entries.filter((candidate) => candidate.license !== "Apache-2.0")) {
        assert.include(notices, `| \`${entry.id}\` | \`${entry.module}\` | ${entry.license} |`)
      }
      assert.notInclude(notices, "mock-aggregator")
    }).pipe(Effect.provide(services)))
})
