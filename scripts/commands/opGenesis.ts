import { Console, Effect, FileSystem, Path } from "effect"
import { Command, Flag } from "effect/cli"
import { HttpClient, HttpClientResponse } from "effect/http"
import * as Crypto from "node:crypto"
import * as Zlib from "node:zlib"

import { CheckFailed, SetupError } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

/** The pinned op-deployer: v0.10+ needs a real SP1 verifier contract for genesis deployments. */
export const opDeployer = {
  version: "0.9.0",
  sha256: {
    "darwin-arm64": "692a64d2c670cfcb568be27de339e52368acb33efa0d94f8477bf2fc5f227b24",
    "darwin-amd64": "19b25487888a2a2b57cd4c87e7ac430371e818f19d8ca3c69033900a768a2c65",
    "linux-amd64": "0607b2a7f1544bfe6220b8eea975a341538ba3873abe6b1c566118ca30638bcc",
    "linux-arm64": "cdb28c95c9807512631404e21b5c75cf28c6e70c7c96aa6fbe5f2c96c1ea1216"
  } as Readonly<Record<string, string>>
} as const

export const l1ChainId = 900
export const l2ChainIds = [901, 902, 903, 904, 905] as const
/** devnet's genesis time (2026-01-01T00:00:00Z): op-deployer stamps the L2 genesis with the time it ran. */
export const genesisTimestamp = 1767225600
/** A fixed CREATE2 salt, so every run deploys the same addresses. */
const salt = `0x${"de".repeat(32)}`
const workspace = "tmp/op-genesis"
const output = "packages/devnet/src/modules/internal/relayer/data/superchain.ts"

// anvil's dev accounts 0, 1, 2, 3, 4, 5 and 9 by role.
const owner = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
const roles = {
  guardian: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  challenger: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
  unsafeBlockSigner: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
  batcher: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
  proposer: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
  vaults: "0xa0Ee7A142d267C1f36714E4a8F75612F20a79720"
}

/** The intent: interop on (the dev feature bit and genesis activation), roles on anvil's dev accounts. */
export const intent = (version: string) =>
  [
    `configType = "custom"`,
    `opDeployerVersion = "${version}"`,
    `l1ChainID = ${l1ChainId}`,
    `fundDevAccounts = false`,
    `l1ContractsLocator = "embedded"`,
    `l2ContractsLocator = "embedded"`,
    `useInterop = true`,
    ``,
    `[superchainRoles]`,
    `  SuperchainProxyAdminOwner = "${owner}"`,
    `  SuperchainGuardian = "${roles.guardian}"`,
    `  Challenger = "${roles.challenger}"`,
    ``,
    `[globalDeployOverrides]`,
    `  devFeatureBitmap = "0x0000000000000000000000000000000000000000000000000000000000000001"`,
    ...l2ChainIds.flatMap((id) => [
      ``,
      `[[chains]]`,
      `  id = "0x${id.toString(16).padStart(64, "0")}"`,
      `  baseFeeVaultRecipient = "${roles.vaults}"`,
      `  l1FeeVaultRecipient = "${roles.vaults}"`,
      `  sequencerFeeVaultRecipient = "${roles.vaults}"`,
      `  operatorFeeVaultRecipient = "${roles.vaults}"`,
      `  eip1559DenominatorCanyon = 250`,
      `  eip1559Denominator = 50`,
      `  eip1559Elasticity = 6`,
      `  gasLimit = 60000000`,
      `  operatorFeeScalar = 0`,
      `  operatorFeeConstant = 0`,
      `  minBaseFee = 0`,
      `  daFootprintGasScalar = 0`,
      `  [chains.deployOverrides]`,
      `    l2GenesisInteropTimeOffset = "0x0"`,
      `  [chains.roles]`,
      `    l1ProxyAdminOwner = "${owner}"`,
      `    l2ProxyAdminOwner = "${owner}"`,
      `    systemConfigOwner = "${owner}"`,
      `    unsafeBlockSigner = "${roles.unsafeBlockSigner}"`,
      `    batcher = "${roles.batcher}"`,
      `    proposer = "${roles.proposer}"`,
      `    challenger = "${roles.challenger}"`
    ]),
    ``
  ].join("\n")

type Account = {
  readonly code?: string
  readonly balance?: string
  readonly nonce?: string
  readonly storage?: Record<string, string>
}
type Alloc = Record<string, Account>

const lower = (address: string) => address.toLowerCase().replace(/^0x/, "")

/** The L1 genesis anvil loads with `--init`: op-deployer's state dump as the alloc, every fork at genesis. */
export const l1Genesis = (dump: Alloc) => ({
  config: {
    chainId: l1ChainId,
    homesteadBlock: 0,
    eip150Block: 0,
    eip155Block: 0,
    eip158Block: 0,
    byzantiumBlock: 0,
    constantinopleBlock: 0,
    petersburgBlock: 0,
    istanbulBlock: 0,
    berlinBlock: 0,
    londonBlock: 0,
    mergeNetsplitBlock: 0,
    shanghaiTime: 0,
    cancunTime: 0,
    pragueTime: 0,
    terminalTotalDifficulty: 0,
    terminalTotalDifficultyPassed: true
  },
  alloc: Object.fromEntries(
    Object.entries(dump)
      .sort(([a], [b]) => (lower(a) < lower(b) ? -1 : 1))
      .map(([address, account]) => [lower(address), {
        ...(account.code === undefined ? {} : { code: account.code }),
        balance: account.balance ?? "0x0",
        ...(account.nonce === undefined ? {} : { nonce: account.nonce }),
        ...(account.storage === undefined ? {} : { storage: account.storage })
      }])
  ),
  timestamp: `0x${genesisTimestamp.toString(16)}`,
  gasLimit: "0x1c9c380",
  difficulty: "0x0",
  baseFeePerGas: "0x3b9aca00",
  extraData: "0x",
  nonce: "0x0",
  mixHash: `0x${"0".repeat(64)}`,
  coinbase: `0x${"0".repeat(40)}`,
  number: "0x0"
})

const implementationSlot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"

/**
 * An L2 genesis with the fixed timestamp and the interop predeploys active: this release installs their
 * implementations through fork-activation transactions, so their code goes at the `0xc0d3…` addresses and the proxies
 * point at it.
 */
export const l2Genesis = (
  genesis: { readonly timestamp: string; readonly alloc: Alloc } & Record<string, unknown>,
  interop: { readonly crossL2Inbox: string; readonly l2ToL2CrossDomainMessenger: string }
) => {
  const alloc: Alloc = { ...genesis.alloc }
  for (const [suffix, code] of [["22", interop.crossL2Inbox], ["23", interop.l2ToL2CrossDomainMessenger]] as const) {
    const implementation = `c0d3c0d3c0d3c0d3c0d3c0d3c0d3c0d3c0d300${suffix}`
    const proxy = `42000000000000000000000000000000000000${suffix}`
    alloc[implementation] = { code, balance: "0x0" }
    alloc[proxy] = {
      ...alloc[proxy],
      storage: { ...alloc[proxy]?.storage, [implementationSlot]: `0x${"0".repeat(24)}${implementation}` }
    }
  }
  return { ...genesis, timestamp: `0x${genesisTimestamp.toString(16)}`, alloc }
}

/** The accounts of `other` that differ from `base` (`null` for one `other` lacks), and the rest of `other`. */
export const diffGenesis = (
  base: { readonly alloc: Alloc },
  other: { readonly alloc: Alloc } & Record<string, unknown>
) => {
  const { alloc, ...rest } = other
  const changed: Record<string, Account | null> = {}
  for (const address of new Set([...Object.keys(base.alloc), ...Object.keys(alloc)])) {
    const before = base.alloc[address]
    const after = alloc[address]
    if (JSON.stringify(before) !== JSON.stringify(after)) changed[address] = after ?? null
  }
  return { header: rest, alloc: changed }
}

/** Rebuilds a genesis from the base and a diff (the inverse of `diffGenesis`). */
export const applyDiff = (
  base: { readonly alloc: Alloc },
  diff: { readonly header: Record<string, unknown>; readonly alloc: Readonly<Record<string, Account | null>> }
) => {
  const alloc: Alloc = { ...base.alloc }
  for (const [address, account] of Object.entries(diff.alloc)) {
    if (account === null) delete alloc[address]
    else alloc[address] = account
  }
  return { ...diff.header, alloc }
}

// gzip without a timestamp (Node writes mtime 0), so the output is reproducible.
const pack = (value: unknown) => Zlib.gzipSync(JSON.stringify(value), { level: 9 }).toString("base64")

/** The generated module: the L1 genesis, the base L2 genesis and per-chain diffs (gzip, base64), and addresses. */
export const renderModule = (input: {
  readonly l1: unknown
  readonly l2Base: { readonly alloc: Alloc } & Record<string, unknown>
  readonly l2: Readonly<Record<number, { readonly alloc: Alloc } & Record<string, unknown>>>
  readonly addresses: Readonly<Record<number, Readonly<Record<string, string>>>>
}) => {
  const diffs = Object.fromEntries(
    Object.entries(input.l2).map(([id, genesis]) => [id, pack(diffGenesis(input.l2Base, genesis))])
  )
  return [
    "// Generated by `node scripts/bin.ts op-genesis`; do not edit.",
    `// OP Stack contracts from op-deployer ${opDeployer.version} (contracts-bedrock, MIT; see THIRD_PARTY_NOTICES.md).`,
    "",
    "/** @internal */",
    `export const opDeployerVersion = "${opDeployer.version}"`,
    "",
    "/** The L1 genesis (chain 900), gzip then base64. @internal */",
    `export const l1 = "${pack(input.l1)}"`,
    "",
    "/** The L2 genesis every chain starts from (chain 901), gzip then base64. @internal */",
    `export const l2Base = "${pack(input.l2Base)}"`,
    "",
    "/** Each L2 chain's genesis as a diff from the base, gzip then base64. @internal */",
    `export const l2Diffs: Readonly<Record<number, string>> = ${JSON.stringify(diffs)}`,
    "",
    "/** Each L2 chain's L1 contracts, from `op-deployer inspect l1`. @internal */",
    `export const addresses: Readonly<Record<number, Readonly<Record<string, \`0x\${string}\`>>>> = ${
      JSON.stringify(input.addresses)
    }`,
    ""
  ].join("\n")
}

const platform = () => {
  const arch = process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "amd64" : undefined
  const os = process.platform === "darwin" ? "darwin" : process.platform === "linux" ? "linux" : undefined
  return arch === undefined || os === undefined ? undefined : `${os}-${arch}`
}

// The pinned release, verified against its SHA-256 before it is unpacked.
const install = Effect.fn("opGenesis.install")(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools
  const target = platform()
  const expected = target === undefined ? undefined : opDeployer.sha256[target]
  if (target === undefined || expected === undefined) {
    return yield* SetupError.make({
      message: `op-genesis: no op-deployer build for ${process.platform}-${process.arch}`
    })
  }
  const name = `op-deployer-${opDeployer.version}-${target}`
  const binary = path.join(directory, name, "op-deployer")
  if (yield* fs.exists(binary)) return binary
  const url =
    `https://github.com/ethereum-optimism/optimism/releases/download/op-deployer%2Fv${opDeployer.version}/${name}.tar.gz`
  const bytes = new Uint8Array(
    yield* HttpClient.get(url).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.arrayBuffer)
    )
  )
  const digest = Crypto.createHash("sha256").update(bytes).digest("hex")
  if (digest !== expected) {
    return yield* SetupError.make({ message: `op-genesis: ${name}.tar.gz has SHA-256 ${digest}, not ${expected}` })
  }
  yield* fs.makeDirectory(directory, { recursive: true })
  const archive = path.join(directory, `${name}.tar.gz`)
  yield* fs.writeFile(archive, bytes)
  yield* tools.run("tar", ["xzf", archive, "-C", directory])
  return binary
})

const json = <A>(text: string) => JSON.parse(text) as A

/** The files of a tar archive by name (ustar: a 512-byte header with the name, prefix and octal size). */
export const untar = (tar: Uint8Array) => {
  const files = new Map<string, Uint8Array>()
  const text = (from: number, length: number) =>
    new TextDecoder().decode(tar.subarray(from, from + length)).replace(/\0.*$/s, "")
  let offset = 0
  while (offset + 512 <= tar.length) {
    const name = text(offset, 100)
    if (name === "") break
    const prefix = text(offset + 345, 155)
    const size = Number.parseInt(text(offset + 124, 12).trim() || "0", 8)
    const full = (prefix === "" ? name : `${prefix}/${name}`).replace(/^\.\//, "")
    files.set(full, tar.subarray(offset + 512, offset + 512 + size))
    offset += 512 + Math.ceil(size / 512) * 512
  }
  return (name: string) => files.get(name)
}

const zstdMagic = Uint8Array.of(0x28, 0xb5, 0x2f, 0xfd)

/** op-deployer embeds its contract artifacts as a zstd tar: the first zstd frame of the binary that decodes. */
export const embeddedArtifacts = Effect.fnUntraced(function*(binary: Uint8Array) {
  const bytes = Buffer.from(binary.buffer, binary.byteOffset, binary.byteLength)
  for (let at = bytes.indexOf(zstdMagic); at !== -1; at = bytes.indexOf(zstdMagic, at + 1)) {
    const tar = yield* Effect.promise(() => zstdPrefix(bytes.subarray(at)))
    if (tar !== undefined && new TextDecoder().decode(tar.subarray(257, 262)) === "ustar") return untar(tar)
  }
  return yield* SetupError.make({ message: "op-genesis: no embedded contract artifacts in op-deployer" })
})

// Decodes the zstd frame at the start of `bytes`, ignoring what follows it; undefined when it does not decode.
const zstdPrefix = (bytes: Uint8Array) =>
  new Promise<Uint8Array | undefined>((resolve) => {
    const chunks: Array<Buffer> = []
    const stream = Zlib.createZstdDecompress()
    stream.on("data", (chunk: Buffer) => chunks.push(chunk))
    stream.on("error", () => resolve(chunks.length === 0 ? undefined : Buffer.concat(chunks)))
    stream.on("end", () => resolve(Buffer.concat(chunks)))
    stream.end(bytes)
  })

/** Runs op-deployer for chain 900 and 901–905 and renders the data module. */
export const generate = Effect.fn("opGenesis.generate")(function*(root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools
  const base = path.join(root, workspace)
  const binary = yield* install(path.join(base, "bin"))
  const work = path.join(base, "work")
  yield* fs.remove(work, { recursive: true, force: true })
  yield* fs.makeDirectory(work, { recursive: true })
  const env = { DEPLOYER_CACHE_DIR: path.join(base, "cache") }
  const versionLine = yield* tools.run(binary, ["--version"])
  const version = versionLine.trim().split(" ").at(-1)!
  yield* tools.run(binary, [
    "init",
    "--l1-chain-id",
    String(l1ChainId),
    "--l2-chain-ids",
    l2ChainIds.join(","),
    "--workdir",
    work,
    "--intent-type",
    "custom"
  ], { env })
  yield* fs.writeFileString(path.join(work, "intent.toml"), intent(version))
  const statePath = path.join(work, "state.json")
  const initial = json<Record<string, unknown>>(yield* fs.readFileString(statePath))
  yield* fs.writeFileString(statePath, JSON.stringify({ ...initial, create2Salt: salt }, null, 2))
  yield* tools.run(binary, ["apply", "--deployment-target", "genesis", "--workdir", work], { env })

  const state = json<{ readonly l1StateDump: string }>(yield* fs.readFileString(statePath))
  const dump = json<Alloc>(Zlib.gunzipSync(Buffer.from(state.l1StateDump, "base64")).toString("utf8"))

  // The interop implementations, from the contract artifacts embedded in the binary.
  const artifacts = yield* embeddedArtifacts(yield* fs.readFile(binary))
  const artifact = (name: string) => {
    const file = artifacts(`forge-artifacts/${name}.sol/${name}.json`)
    if (file === undefined) return SetupError.make({ message: `op-genesis: no ${name} artifact in op-deployer` })
    return Effect.succeed(
      json<{ readonly deployedBytecode: { readonly object: string } }>(new TextDecoder().decode(file)).deployedBytecode
        .object
    )
  }
  const interop = {
    crossL2Inbox: yield* artifact("CrossL2Inbox"),
    l2ToL2CrossDomainMessenger: yield* artifact("L2ToL2CrossDomainMessenger")
  }

  const l2: Record<number, { readonly alloc: Alloc; readonly timestamp: string } & Record<string, unknown>> = {}
  const addresses: Record<number, Record<string, string>> = {}
  for (const id of l2ChainIds) {
    const genesis = json<{ readonly alloc: Alloc; readonly timestamp: string }>(
      yield* tools.run(binary, ["inspect", "genesis", "--workdir", work, String(id)], { env })
    )
    l2[id] = l2Genesis(genesis, interop)
    addresses[id] = json(yield* tools.run(binary, ["inspect", "l1", "--workdir", work, String(id)], { env }))
  }
  return renderModule({ l1: l1Genesis(dump), l2Base: l2[l2ChainIds[0]]!, l2, addresses })
})

const run = Effect.fn("op-genesis")(function*(options: { readonly check: boolean }) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = process.cwd()
  const rendered = yield* generate(root)
  const file = path.join(root, output)
  if (options.check) {
    const current = (yield* fs.exists(file)) ? yield* fs.readFileString(file) : ""
    if (current !== rendered) {
      return yield* CheckFailed.make({ check: "op-genesis", problems: [`${output} differs from a fresh generation`] })
    }
    return yield* Console.log("op-genesis: ok")
  }
  yield* fs.writeFileString(file, rendered)
  return yield* Console.log(`op-genesis: wrote ${output} (${Math.round(rendered.length / 1024)} KiB)`)
})

export const opGenesis = Command.make(
  "op-genesis",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Regenerate and fail when the committed data differs, instead of writing it")
    )
  },
  ({ check }) => run({ check })
).pipe(
  Command.withDescription("Generate the bundled OP Stack superchain genesis (L1 900, L2 901–905) with op-deployer")
)
