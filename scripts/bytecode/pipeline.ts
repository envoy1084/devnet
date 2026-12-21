import { Effect, FileSystem, Path } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { getAddress, getContractAddress, type Hex, keccak256, slice } from "viem"

import { CheckFailed, SetupError } from "../errors.ts"
import { Tools } from "../services/Tools.ts"
import { build } from "./forge.ts"
import * as Hardhat from "./hardhat.ts"
import { fixtureModule, renderFixture, renderModules, renderNotices } from "./render.ts"
import { artifactFixtures, type Data, type Entry, layout, load } from "./sources.ts"

/** Every generated file, by path relative to `root`, rendered from a fresh compile. */
export const generate = Effect.fnUntraced(function*(root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { data, sources } = yield* load(root)
  const files = new Map<string, string>()

  const contracts = yield* build(path.join(root, layout.contracts))
  for (const [file, text] of yield* renderModules(sources, data, contracts.artifact)) {
    files.set(path.join(layout.modules, `${file}.ts`), text)
  }
  files.set(layout.notices, renderNotices(sources))

  const fixtureDirectory = path.join(root, layout.fixtures)
  const fixtures = yield* build(fixtureDirectory)
  for (const file of (yield* fs.readDirectory(fixtureDirectory)).filter((name) => name.endsWith(".sol")).sort()) {
    files.set(path.join(layout.fixtures, fixtureModule(file)), renderFixture(file, yield* fixtures.contractsOf(file)))
  }

  // Artifacts as the toolchains write them, re-indented so a diff stays readable.
  const pretty = (text: string) => `${JSON.stringify(JSON.parse(text), null, 2)}\n`
  const hardhat = yield* Hardhat.build(fixtureDirectory, [...new Set(artifactFixtures.map(([file]) => file))])
  for (const [file, contract] of artifactFixtures) {
    files.set(
      path.join(layout.artifacts, "foundry", file, `${contract}.json`),
      pretty(yield* fixtures.raw(file, contract))
    )
    files.set(
      path.join(layout.artifacts, "hardhat", "contracts", file, `${contract}.json`),
      pretty(yield* hardhat.raw(file, contract))
    )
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
    if (entry.kind === "creation-code") {
      if (record?.bytecode === undefined) {
        problems.push(`${entry.id}: contracts/data/${entry.id}.json is missing; run bytecode --fetch ${entry.id}`)
      } else if (keccak256(record.bytecode as Hex) !== entry.codeHash) {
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
    for (const child of entry.children ?? []) {
      const created = getContractAddress({ from: entry.expectedAddress as Hex, nonce: BigInt(child.nonce) })
      if (getAddress(created) !== getAddress(child.address)) {
        problems.push(`${entry.id}: its child ${child.label} is created at ${created}, not ${child.address}`)
      }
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

const writeData = Effect.fnUntraced(function*(root: string, id: string, record: Data) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { data } = yield* load(root)
  yield* fs.writeFileString(
    path.join(root, layout.contracts, "data", `${id}.json`),
    `${JSON.stringify({ ...data.get(id), ...record }, null, 2)}\n`
  )
})

const updateEntry = Effect.fnUntraced(function*(root: string, id: string, update: Readonly<Record<string, unknown>>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { sources } = yield* load(root)
  const updated = {
    entries: sources.entries.map((candidate) => candidate.id === id ? { ...candidate, ...update } : candidate)
  }
  yield* fs.writeFileString(
    path.join(root, layout.contracts, "bytecode.sources.json"),
    `${JSON.stringify(updated, null, 2)}\n`
  )
})

const get = Effect.fnUntraced(function*(url: string) {
  const client = yield* HttpClient.HttpClient
  const response = yield* client.execute(HttpClientRequest.get(url))
  if (response.status !== 200) {
    return yield* SetupError.make({ message: `bytecode: GET ${url} answered ${response.status}` })
  }
  return yield* response.text
})

const artifactCode = (artifact: {
  readonly abi: ReadonlyArray<unknown>
  readonly bytecode: { readonly object: string } | string
}) => ({
  abi: artifact.abi,
  bytecode: typeof artifact.bytecode === "string" ? artifact.bytecode : artifact.bytecode.object
})

// The first hex literal after `name`, such as the creation code a TypeScript source concatenates with arguments.
const literalAfter = (text: string, name: string, file: string) => {
  const match = new RegExp(`${name}[\\s\\S]*?"(0x[0-9a-fA-F]+)"`).exec(text)
  return match === null
    ? SetupError.make({ message: `bytecode: ${file} has no hex literal after ${name}` })
    : Effect.succeed(match[1]!)
}

type Create2Entry = Extract<Entry, { readonly kind: "create2-calldata" }>

// The exported `constant` of the source file at its pinned commit on GitHub.
const calldataFromSource = Effect.fnUntraced(function*(entry: Create2Entry) {
  const repo = entry.source.repo.replace(/^https:\/\/github.com\//, "")
  const text = yield* get(`https://raw.githubusercontent.com/${repo}/${entry.source.commit}/${entry.source.path}`)
  const match = new RegExp(`export const ${entry.constant}(?:: Hex)?\\s*=\\s*"(0x[0-9a-fA-F]+)"`).exec(text)
  if (match === null) {
    return yield* SetupError.make({ message: `bytecode: ${entry.source.path} has no ${entry.constant}` })
  }
  return { calldata: match[1]!, from: `${entry.source.path}@${entry.source.commit.slice(0, 12)}` }
})

// The input of the deploy transaction, which called the factory directly.
const calldataFromTransaction = Effect.fnUntraced(function*(
  entry: Create2Entry,
  transaction: { readonly chainId: number; readonly hash: string },
  url: string | undefined
) {
  if (url === undefined) return yield* SetupError.make({ message: `bytecode: --fetch ${entry.id} needs --rpc-url` })
  const chainId = Number(yield* rpc(url, "eth_chainId", []))
  if (chainId !== transaction.chainId) {
    return yield* SetupError.make({
      message: `bytecode: the RPC serves chain ${chainId}, "${entry.id}" was deployed on ${transaction.chainId}`
    })
  }
  const sent = (yield* rpc(url, "eth_getTransactionByHash", [transaction.hash])) as {
    readonly to: string | null
    readonly input: string
  }
  if (sent.to === null || getAddress(sent.to) !== getAddress(entry.factory)) {
    return yield* SetupError.make({ message: `bytecode: ${transaction.hash} does not call ${entry.factory}` })
  }
  return { calldata: sent.input, from: `transaction ${transaction.hash}` }
})

/**
 * Refreshes one entry's data of record from its source:
 *
 * - `chain-code`: the runtime code at the latest block of the chain at `url` (these contracts are immutable, so any
 *   block after their deploy has the same code), the block it was read at, and its code hash;
 * - `create2-calldata`: the exported `constant` of the source file at its pinned commit on GitHub, or the input of
 *   its deploy `transaction` (read from `url`); with `url`, also the hash of the runtime code at its address;
 * - `creation-code`: the creation code and ABI of the artifact in the published npm package, or the hex literal after
 *   `constant` in one of its TypeScript files.
 */
export const fetchEntry = Effect.fnUntraced(function*(root: string, id: string, url: string | undefined) {
  const { sources } = yield* load(root)
  const entry = sources.entries.find((candidate) => candidate.id === id)
  if (entry === undefined || entry.kind === "solidity") {
    return yield* SetupError.make({ message: `bytecode: "${id}" is not an entry with data of record` })
  }

  if (entry.kind === "create2-calldata") {
    const calldata = entry.transaction === undefined
      ? yield* calldataFromSource(entry)
      : yield* calldataFromTransaction(entry, entry.transaction, url)
    yield* writeData(root, id, { calldata: calldata.calldata })
    // The runtime code the live chain has at the address, which an install must reproduce.
    if (url !== undefined) {
      const runtime = (yield* rpc(url, "eth_getCode", [entry.expectedAddress, "latest"])) as Hex
      if (runtime === "0x") return yield* SetupError.make({ message: `bytecode: no code at ${entry.expectedAddress}` })
      yield* updateEntry(root, id, { codeHash: keccak256(runtime) })
    }
    return { from: calldata.from, bytes: (calldata.calldata.length - 2) / 2 }
  }

  if (entry.kind === "creation-code") {
    const tools = yield* Tools
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "devnet-bytecode-npm-" })
    const [spec, file] = entry.npm.split("#") as [string, string]
    const tarball = (yield* tools.run("npm", ["pack", spec, "--silent", "--pack-destination", scratch])).trim()
    yield* tools.run("tar", ["-xzf", path.join(scratch, tarball), "-C", scratch])
    const text = yield* fs.readFileString(path.join(scratch, "package", file))
    const { abi, bytecode } = entry.constant === undefined
      ? artifactCode(JSON.parse(text))
      : { abi: [], bytecode: yield* literalAfter(text, entry.constant, file) }
    yield* writeData(root, id, { bytecode, abi })
    yield* updateEntry(root, id, { codeHash: keccak256(bytecode as Hex) })
    return { from: entry.npm, bytes: (bytecode.length - 2) / 2 }
  }

  if (url === undefined) return yield* SetupError.make({ message: `bytecode: --fetch ${id} needs --rpc-url` })
  const chainId = Number(yield* rpc(url, "eth_chainId", []))
  if (chainId !== entry.chainId) {
    return yield* SetupError.make({
      message: `bytecode: the RPC serves chain ${chainId}, "${id}" is on ${entry.chainId}`
    })
  }
  const blockNumber = Number(yield* rpc(url, "eth_blockNumber", []))
  const runtime = (yield* rpc(url, "eth_getCode", [entry.address, `0x${blockNumber.toString(16)}`])) as Hex
  if (runtime === "0x") return yield* SetupError.make({ message: `bytecode: no code at ${entry.address}` })
  yield* writeData(root, id, { runtime })
  yield* updateEntry(root, id, { blockNumber, codeHash: keccak256(runtime) })
  return { from: `block ${blockNumber}`, bytes: (runtime.length - 2) / 2 }
}, Effect.scoped)
