/**
 * The engine's configuration from the dev bundler's options and the chain.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Address, type Client, type Hex, parseEther } from "viem"

import type * as Chain from "../../Chain.ts"
import type { Config } from "./engine.ts"
import { entryPoints, type Version, versions } from "./entryPoints.ts"
import { chainPrecompiles } from "./erc7562/check.ts"
import { defaultLimits, type Limits } from "./erc7562/reputation.ts"
import { type BundlerRpcError, invalidParams } from "./errors.ts"
import { request } from "./node.ts"

// anvil's names for the hardforks before Prague, which do not charge EIP-7623's calldata floor.
const beforePrague = new Set([
  "frontier",
  "homestead",
  "dao",
  "tangerine",
  "spuriousdragon",
  "byzantium",
  "constantinople",
  "petersburg",
  "istanbul",
  "muirglacier",
  "berlin",
  "london",
  "arrowglacier",
  "grayglacier",
  "paris",
  "merge",
  "shanghai",
  "cancun"
])

/** @internal */
export const engineConfig = Effect.fnUntraced(function*(
  client: Client,
  options: {
    readonly rpc: Chain.Handle<string, any> | { readonly url: string }
    readonly entryPoints?: ReadonlyArray<Version> | "detect" | undefined
    readonly bundling?: Config["bundling"] | undefined
    readonly validation?: Config["validation"] | undefined
    readonly executors?: number | undefined
    readonly maxBundleSize?: number | undefined
    readonly mempool?: {
      readonly maxPerSender?: number | undefined
      readonly replacementBumpPercent?: number | undefined
    } | undefined
    readonly gas?: { readonly margin?: number | undefined; readonly maxIterations?: number | undefined } | undefined
    readonly fees?: { readonly priorityFee?: bigint | undefined } | undefined
    readonly compliance?: {
      readonly collector?: "js" | "struct" | undefined
      readonly minStake?: bigint | undefined
      readonly minUnstakeDelay?: number | undefined
      readonly precompiles?: "chain" | ReadonlyArray<Address> | undefined
      readonly reputation?: boolean | undefined
      readonly limits?: Partial<Limits> | undefined
    } | undefined
  }
): Effect.fn.Return<Config & { readonly mines: boolean }, BundlerRpcError> {
  const chainId = "url" in options.rpc ? Number(yield* request<Hex>(client, "eth_chainId")) : options.rpc.chainId
  const selected: Array<Version> = []
  for (
    const version of options.entryPoints === undefined || options.entryPoints === "detect"
      ? versions
      : options.entryPoints
  ) {
    const code = yield* request<Hex>(client, "eth_getCode", [entryPoints[version].address, "latest"])
    if (code !== "0x") selected.push(version)
    else if (options.entryPoints !== undefined && options.entryPoints !== "detect") {
      return yield* invalidParams(`EntryPoint ${version} is not deployed on this chain`)
    }
  }
  const info = yield* request<{ readonly hardFork: string }>(client, "anvil_nodeInfo")
  const automine = yield* request<boolean>(client, "anvil_getAutomine")
  const interval = yield* request<number | null>(client, "anvil_getIntervalMining")
  const precompiles = options.compliance?.precompiles
  const calldataFloor = !beforePrague.has(info.hardFork.toLowerCase().replace(/[^a-z]/g, ""))
  return {
    mines: automine || (interval !== null && interval > 0),
    client,
    chainId,
    chain: "url" in options.rpc ? "standalone" : options.rpc.name,
    entryPoints: selected.map((version) => entryPoints[version]),
    bundling: options.bundling ?? "immediate",
    validation: options.validation ?? "entrypoint",
    executors: options.executors ?? 1,
    maxBundleSize: options.maxBundleSize ?? 16,
    maxPerSender: options.mempool?.maxPerSender ?? 4,
    replacementBumpPercent: options.mempool?.replacementBumpPercent ?? 10,
    margin: options.gas?.margin ?? 0.1,
    maxIterations: options.gas?.maxIterations ?? 20,
    priorityFee: options.fees?.priorityFee ?? BigInt(1_000_000),
    compliance: {
      collector: options.compliance?.collector ?? "js",
      minStake: options.compliance?.minStake ?? parseEther("1"),
      minUnstakeDelay: BigInt(options.compliance?.minUnstakeDelay ?? 86_400),
      precompiles: precompiles === undefined || precompiles === "chain"
        ? yield* chainPrecompiles(client)
        : new Set(precompiles.map((address) => BigInt(address))),
      url: "url" in options.rpc ? options.rpc.url : options.rpc.rpcUrl,
      calldataFloor,
      expectedBundleSize: 1
    },
    reputation: {
      tracking: options.compliance?.reputation ?? true,
      limits: { ...defaultLimits, ...options.compliance?.limits }
    },
    calldataFloor
  }
})
