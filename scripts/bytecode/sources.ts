import { Effect, FileSystem, Path, Schema } from "effect"

import { SetupError } from "../errors.ts"

/** The fixture contracts whose Foundry and Hardhat artifacts are committed as files. */
export const artifactFixtures: ReadonlyArray<readonly [file: string, contract: string]> = [
  ["Counter.sol", "Counter"],
  ["Linked.sol", "MathLib"],
  ["Linked.sol", "UsesLib"],
  ["Immutable.sol", "Immutable"],
  ["Errors.sol", "Errors"]
]

/** Where the bytecode pipeline reads and writes, relative to the repository root. */
export const layout = {
  contracts: "packages/devnet/contracts",
  fixtures: "packages/devnet/test/fixtures/contracts",
  /** Artifacts as Foundry and Hardhat write them, for devnet's artifact loaders' tests. */
  artifacts: "packages/devnet/test/fixtures/artifacts",
  modules: "packages/devnet/src/modules/internal",
  notices: "packages/devnet/THIRD_PARTY_NOTICES.md"
} as const

const Source = Schema.Struct({
  repo: Schema.String,
  commit: Schema.String,
  path: Schema.String,
  copyright: Schema.String
})

const common = {
  id: Schema.String,
  /** The name the generated module data exports it under. */
  export: Schema.String,
  module: Schema.Literals(["canonical", "safe", "tokens", "feeds", "aa", "relayer"]),
  /** The generated file under the module's directory: `bytecode` (the default) or `data/<file>`. */
  file: Schema.optionalKey(Schema.String),
  /** An SPDX expression. */
  license: Schema.String,
  source: Source
}

/** A contract compiled from `packages/devnet/contracts`. */
const Solidity = Schema.Struct({ ...common, kind: Schema.Literal("solidity"), artifact: Schema.String })

/** Runtime code taken from a live chain, kept in `contracts/data/<id>.json`. */
const ChainCode = Schema.Struct({
  ...common,
  kind: Schema.Literal("chain-code"),
  address: Schema.String,
  chainId: Schema.Number,
  blockNumber: Schema.Number,
  codeHash: Schema.String
})

/**
 * A CREATE2 deploy through a factory: calldata (salt, then init code) in `contracts/data/<id>.json`, read from the
 * exported `constant` of the source file at its commit, or from the input of the deploy `transaction` on a live chain.
 * `children` are contracts its constructor creates, at CREATE addresses of the deployed contract. `codeHash` is the
 * hash of the runtime code the live chain has at `expectedAddress`. With `abiFile`, its ABI goes to `data/<abiFile>`
 * apart from the deploy data, so code that only deploys it never type-checks the ABI.
 */
const Create2Calldata = Schema.Struct({
  ...common,
  kind: Schema.Literal("create2-calldata"),
  factory: Schema.String,
  expectedAddress: Schema.String,
  constant: Schema.optionalKey(Schema.String),
  transaction: Schema.optionalKey(Schema.Struct({ chainId: Schema.Number, hash: Schema.String })),
  children: Schema.optionalKey(
    Schema.Array(Schema.Struct({ label: Schema.String, nonce: Schema.Number, address: Schema.String }))
  ),
  codeHash: Schema.optionalKey(Schema.String),
  abiFile: Schema.optionalKey(Schema.String)
})

/**
 * Creation code and ABI from a compiled artifact published in an npm package (`package@version`, file `path`), kept
 * in `contracts/data/<id>.json`; `codeHash` is the creation code's hash.
 */
const CreationCode = Schema.Struct({
  ...common,
  kind: Schema.Literal("creation-code"),
  npm: Schema.String,
  /** For a `.ts` file in the package: the function or constant whose first hex literal is the creation code. */
  constant: Schema.optionalKey(Schema.String),
  codeHash: Schema.String
})

export const Entry = Schema.Union([Solidity, ChainCode, Create2Calldata, CreationCode])
export type Entry = typeof Entry.Type

export const Sources = Schema.Struct({ entries: Schema.Array(Entry) })
export type Sources = typeof Sources.Type

/** The data of record of a `chain-code`, `create2-calldata` or `creation-code` entry. */
export const Data = Schema.Struct({
  runtime: Schema.optionalKey(Schema.String),
  calldata: Schema.optionalKey(Schema.String),
  /** The canonical pre-EIP-155 deploy transaction, from the source's README, and its signer. */
  presigned: Schema.optionalKey(Schema.Struct({ sender: Schema.String, transaction: Schema.String })),
  /** A `creation-code` entry's creation code and ABI; a `create2-calldata` entry may carry its contract's ABI. */
  bytecode: Schema.optionalKey(Schema.String),
  abi: Schema.optionalKey(Schema.Array(Schema.Unknown))
})
export type Data = typeof Data.Type

const decode = <S extends Schema.Top>(schema: S, file: string, text: string) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(text).pipe(
    Effect.mapError((issue) => SetupError.make({ message: `${file}: ${issue.message}` }))
  ) as Effect.Effect<S["Type"], SetupError>

/** Reads `bytecode.sources.json` and each entry's data of record under `root`. */
export const load = Effect.fnUntraced(function*(root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(root, layout.contracts, "bytecode.sources.json")
  const sources = yield* decode(Sources, file, yield* fs.readFileString(file))
  const data = new Map<string, Data>()
  for (const entry of sources.entries) {
    if (entry.kind === "solidity") continue
    const dataFile = path.join(root, layout.contracts, "data", `${entry.id}.json`)
    if (!(yield* fs.exists(dataFile))) continue
    data.set(entry.id, yield* decode(Data, dataFile, yield* fs.readFileString(dataFile)))
  }
  return { sources, data }
})
