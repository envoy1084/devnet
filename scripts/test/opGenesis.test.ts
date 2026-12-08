import * as NodeServices from "@effect/platform-node/NodeServices"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Path } from "effect"
import { execFileSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import * as Zlib from "node:zlib"

import type * as DataModule from "../../packages/devnet/src/modules/internal/relayer/data/superchain.ts"
import {
  applyDiff,
  diffGenesis,
  genesisTimestamp,
  intent,
  l1Genesis,
  l2Genesis,
  renderModule,
  untar
} from "../commands/opGenesis.ts"

// Package sources load as they are (no runtime imports).
const Data = (await import(
  pathToFileURL(`${process.cwd()}/packages/devnet/src/modules/internal/relayer/data/superchain.ts`).href
)) as typeof DataModule

const unpack = <A>(base64: string): A => JSON.parse(Zlib.gunzipSync(Buffer.from(base64, "base64")).toString("utf8"))

// The committed data: a real op-deployer L2 genesis and the diff of chain 902.
const base = unpack<{ readonly alloc: Record<string, never>; readonly timestamp: string }>(Data.l2Base)
const real902 = applyDiff(base, unpack(Data.l2Diffs[902]!)) as
  & { readonly alloc: Record<string, never> }
  & Record<string, unknown>

describe("op-genesis", () => {
  it("rebuilds a chain's genesis from the base and its diff", () => {
    const diff = diffGenesis(base, real902)
    assert.isAtMost(Object.keys(diff.alloc).length, 10)
    assert.deepStrictEqual(applyDiff(base, diff), real902)
    const removed = diffGenesis(real902, { ...real902, alloc: {} })
    assert.deepStrictEqual(applyDiff(real902, removed).alloc, {})
  })

  it("pins the timestamp and activates the interop predeploys", () => {
    const patched = l2Genesis({ timestamp: "0x1", alloc: {} }, {
      crossL2Inbox: "0xaa",
      l2ToL2CrossDomainMessenger: "0xbb"
    })
    assert.strictEqual(Number(patched.timestamp), genesisTimestamp)
    assert.strictEqual(patched.alloc["c0d3c0d3c0d3c0d3c0d3c0d3c0d3c0d3c0d30022"]?.code, "0xaa")
    assert.strictEqual(
      patched.alloc["4200000000000000000000000000000000000023"]?.storage?.[
        "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"
      ],
      "0x000000000000000000000000c0d3c0d3c0d3c0d3c0d3c0d3c0d3c0d3c0d30023"
    )
    assert.strictEqual(base.timestamp, `0x${genesisTimestamp.toString(16)}`)
  })

  it("builds the L1 genesis with every fork at genesis and lowercase addresses", () => {
    const genesis = l1Genesis({ "0xABCDEF0000000000000000000000000000000001": { code: "0x00", nonce: "0x1" } })
    assert.strictEqual(genesis.config.chainId, 900)
    assert.strictEqual(genesis.config.pragueTime, 0)
    assert.deepStrictEqual(Object.keys(genesis.alloc), ["abcdef0000000000000000000000000000000001"])
  })

  it("renders the same module for the same input", () => {
    const input = {
      l1: { a: 1 },
      l2Base: base,
      l2: { 902: real902 },
      addresses: { 902: { OptimismPortalProxy: "0x01" } }
    }
    assert.strictEqual(renderModule(input), renderModule(input))
    assert.include(intent("0.9.0"), `l2GenesisInteropTimeOffset = "0x0"`)
  })

  it.effect("reads files from a tar written by the system's tar", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const directory = yield* fs.makeTempDirectoryScoped()
      yield* fs.makeDirectory(path.join(directory, "forge-artifacts", "A.sol"), { recursive: true })
      yield* fs.writeFileString(path.join(directory, "forge-artifacts", "A.sol", "A.json"), "{\"ok\":true}")
      const archive = path.join(directory, "a.tar")
      execFileSync("tar", ["--format", "ustar", "-cf", archive, "-C", directory, "forge-artifacts"])
      const read = untar(new Uint8Array(yield* fs.readFile(archive)))
      assert.strictEqual(new TextDecoder().decode(read("forge-artifacts/A.sol/A.json")), "{\"ok\":true}")
      assert.strictEqual(read("missing"), undefined)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)))
})
