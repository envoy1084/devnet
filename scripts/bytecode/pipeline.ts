import { Effect, FileSystem, Path } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { getAddress, getContractAddress, type Hex, keccak256, slice } from "viem"

import { CheckFailed, SetupError } from "../errors.ts"
import { build } from "./forge.ts"
import { fixtureModule, renderFixture, renderModules, renderNotices } from "./render.ts"
import { type Data, type Entry, layout, load } from "./sources.ts"

/** Every generated file, by path relative to `root`, rendered from a fresh compile. */
export const generate = Effect.fnUntraced(function*(root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { data, sources } = yield* load(root)
  const files = new Map<string, string>()

  const contracts = yield* build(path.join(root, layout.contracts))
  for (const [module, text] of yield* renderModules(sources, data, contracts.artifact)) {
    files.set(path.join(layout.modules, module, "bytecode.ts"), text)
  }
  files.set(layout.notices, renderNotices(sources))

  const fixtureDirectory = path.join(root, layout.fixtures)
  const fixtures = yield* build(fixtureDirectory)
  for (const file of (yield* fs.readDirectory(fixtureDirectory)).filter((name) => name.endsWith(".sol")).sort()) {
    files.set(path.join(layout.fixtures, fixtureModule(file)), renderFixture(file, yield* fixtures.contractsOf(file)))
  }
  return { files, sources, data }
}, Effect.scoped)

/** Problems with the data of record: a runtime whose hash is not the recorded one, a CREATE2 address that drifted. */
export const dataProblems = (entries: ReadonlyArray<Entry>, data: ReadonlyMap<string, Data>): Array<string> => {
  const problems: Array<string> = []
  for (const entry of entries) {
    if (entry.kind === "solidity") continue
    const record = data.get(entry.id)
    if (entry.kind === "chain-code") {
      if (record?.runtime === undefined) {
        problems.push(`${entry.id}: contracts/data/${entry.id}.json is missing; run bytecode --fetch ${entry.id}`)
      } else if (keccak256(record.runtime as Hex) !== entry.codeHash) {
        problems.push(`${entry.id}: contracts/data/${entry.id}.json does not match its recorded code hash`)
      }
      continue
    }
    if (record?.calldata === undefined) {
      problems.push(`${entry.id}: contracts/data/${entry.id}.json has no calldata`)
      continue
    }
    const calldata = record.calldata as Hex
    const address = getContractAddress({
      opcode: "CREATE2",
      from: entry.factory as Hex,
      salt: slice(calldata, 0, 32),
      bytecode: slice(calldata, 32)
    })
    if (getAddress(address) !== getAddress(entry.expectedAddress)) {
      problems.push(`${entry.id}: its calldata deploys to ${address}, not ${entry.expectedAddress}`)
    }
  }
  return problems
}

/** Regenerates every file and writes the ones that changed; the data of record must be sound. */
export const write = Effect.fnUntraced(function*(root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { data, files, sources } = yield* generate(root)
  const problems = dataProblems(sources.entries, data)
  if (problems.length > 0) return yield* CheckFailed.make({ check: "bytecode", problems })
  const written: Array<string> = []
  for (const [file, text] of files) {
    const target = path.join(root, file)
    const current = yield* fs.readFileString(target).pipe(Effect.orElseSucceed(() => undefined))
    if (current === text) continue
    yield* fs.makeDirectory(path.dirname(target), { recursive: true })
    yield* fs.writeFileString(target, text)
    written.push(file)
  }
  return written
})

/** Recompiles and compares every generated file with the committed one, and checks the data of record. */
export const check = Effect.fnUntraced(function*(root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { data, files, sources } = yield* generate(root)
  const problems = dataProblems(sources.entries, data)
  for (const [file, text] of files) {
    const current = yield* fs.readFileString(path.join(root, file)).pipe(Effect.orElseSucceed(() => undefined))
    if (current === undefined) problems.push(`${file}: missing; run node scripts/bin.ts bytecode`)
    else if (current !== text) problems.push(`${file}: stale; run node scripts/bin.ts bytecode`)
  }
  if (problems.length > 0) return yield* CheckFailed.make({ check: "bytecode", problems })
  return files.size
})

const rpc = Effect.fnUntraced(function*(url: string, method: string, params: ReadonlyArray<unknown>) {
  const client = yield* HttpClient.HttpClient
  const response = yield* client.execute(
    HttpClientRequest.post(url).pipe(HttpClientRequest.bodyJsonUnsafe({ jsonrpc: "2.0", id: 1, method, params }))
  )
  const body = (yield* response.json) as { readonly result?: unknown; readonly error?: { readonly message: string } }
  if (body.result === undefined) {
    return yield* SetupError.make({ message: `${method}: ${body.error?.message ?? "no result"}` })
  }
  return body.result
})

/**
 * Refreshes one `chain-code` entry from a live chain: its runtime code at the latest block (these contracts are
 * immutable, so any block after their deploy has the same code), the block it was read at, and its code hash.
 */
export const fetchEntry = Effect.fnUntraced(function*(root: string, id: string, url: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { sources } = yield* load(root)
  const entry = sources.entries.find((candidate) => candidate.id === id)
  if (entry === undefined || entry.kind !== "chain-code") {
    return yield* SetupError.make({ message: `bytecode: "${id}" is not a chain-code entry` })
  }
  const chainId = Number(yield* rpc(url, "eth_chainId", []))
  if (chainId !== entry.chainId) {
    return yield* SetupError.make({
      message: `bytecode: the RPC serves chain ${chainId}, "${id}" is on ${entry.chainId}`
    })
  }
  const blockNumber = Number(yield* rpc(url, "eth_blockNumber", []))
  const runtime = (yield* rpc(url, "eth_getCode", [entry.address, `0x${blockNumber.toString(16)}`])) as Hex
  if (runtime === "0x") return yield* SetupError.make({ message: `bytecode: no code at ${entry.address}` })

  const { data } = yield* load(root)
  yield* fs.writeFileString(
    path.join(root, layout.contracts, "data", `${id}.json`),
    `${JSON.stringify({ ...data.get(id), runtime }, null, 2)}\n`
  )
  const updated = {
    entries: sources.entries.map((candidate) =>
      candidate.id === id ? { ...candidate, blockNumber, codeHash: keccak256(runtime) } : candidate
    )
  }
  yield* fs.writeFileString(
    path.join(root, layout.contracts, "bytecode.sources.json"),
    `${JSON.stringify(updated, null, 2)}\n`
  )
  return { blockNumber, codeHash: keccak256(runtime), bytes: (runtime.length - 2) / 2 }
})
