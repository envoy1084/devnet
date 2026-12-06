/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as HttpClient from "effect/http/HttpClient"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type { Address, Hex } from "viem"

import type * as Anvil from "../Anvil.ts"
import type { Network } from "../AnvilOptions.ts"
import * as DevnetError from "../DevnetError.ts"
import type * as Hardfork from "../Hardfork.ts"
import * as jsonRpc from "./jsonRpc.ts"

const NodeInfoResponse = Schema.Struct({
  hardFork: Schema.String,
  network: Schema.String,
  environment: Schema.Struct({ baseFee: Schema.String, chainId: Schema.Number, gasLimit: Schema.String }),
  forkConfig: Schema.Struct({
    forkUrl: Schema.NullOr(Schema.String),
    forkBlockNumber: Schema.NullOr(Schema.Number)
  })
})

const ConfigOut = Schema.Struct({
  available_accounts: Schema.Array(Schema.String),
  private_keys: Schema.Array(Schema.String)
})

const failure = (chain: string, reason: DevnetError.Reason) =>
  new DevnetError.DevnetError({ module: "Anvil", method: "start", chain, reason })

/**
 * Sends one JSON-RPC request to a node devnet started and returns its result.
 *
 * @internal
 */
export const call = (
  chain: string,
  url: string,
  method: string,
  params: ReadonlyArray<unknown>
): Effect.Effect<unknown, DevnetError.DevnetError, HttpClient.HttpClient> =>
  jsonRpc.request(url, method, params).pipe(
    Effect.mapError((cause) =>
      failure(chain, new DevnetError.TransportFailed({ host: new URL(url).host, description: cause.message, cause }))
    ),
    Effect.flatMap((outcome) =>
      outcome._tag === "Result"
        ? Effect.succeed(outcome.result)
        : Effect.fail(
          failure(chain, new DevnetError.RpcFailed({ method, code: outcome.code, description: outcome.message }))
        )
    )
  )

const hexToBigInt = (hex: string) => BigInt(hex)

/**
 * Reads `anvil_nodeInfo`: the hardfork, network and chain id the node runs with.
 *
 * @internal
 */
export const nodeInfo = (
  chain: string,
  url: string
): Effect.Effect<Anvil.NodeInfo, DevnetError.DevnetError, HttpClient.HttpClient> =>
  call(chain, url, "anvil_nodeInfo", []).pipe(
    Effect.flatMap((result) =>
      Effect.mapError(
        Schema.decodeUnknownEffect(NodeInfoResponse)(result),
        (cause) =>
          failure(chain, new DevnetError.RpcFailed({ method: "anvil_nodeInfo", description: cause.message, cause }))
      )
    ),
    Effect.map((info) => ({
      hardFork: info.hardFork,
      network: info.network,
      chainId: info.environment.chainId,
      baseFee: hexToBigInt(info.environment.baseFee),
      gasLimit: hexToBigInt(info.environment.gasLimit),
      forkUrlHost: info.forkConfig.forkUrl === null ? undefined : URL.parse(info.forkConfig.forkUrl)?.host,
      forkBlockNumber: info.forkConfig.forkBlockNumber === null ? undefined : BigInt(info.forkConfig.forkBlockNumber)
    }))
  )

/**
 * Checks that a started node runs what was asked for: the hardfork, the network and, when known, the chain id.
 *
 * @internal
 */
export const verifyNodeInfo = (
  chain: string,
  expected: { readonly hardfork: Hardfork.Resolved; readonly network: Network; readonly chainId: number | undefined },
  info: Anvil.NodeInfo
): Result.Result<void, DevnetError.DevnetError> => {
  const mismatch = (description: string) =>
    Result.fail(
      failure(chain, new DevnetError.ReadinessFailed({ process: "anvil", check: "anvil_nodeInfo", description }))
    )
  if (info.hardFork.toLowerCase() !== expected.hardfork.name.toLowerCase()) {
    return mismatch(`anvil_nodeInfo reports hardfork ${info.hardFork}, expected ${expected.hardfork.name}`)
  }
  if (info.network !== expected.network) {
    return mismatch(`anvil_nodeInfo reports network ${info.network}, expected ${expected.network}`)
  }
  if (expected.chainId !== undefined && info.chainId !== expected.chainId) {
    return mismatch(`anvil_nodeInfo reports chain id ${info.chainId}, expected ${expected.chainId}`)
  }
  return Result.succeed(undefined)
}

/**
 * Reads the dev accounts and their keys from anvil's `--config-out` file.
 *
 * @internal
 */
export const accounts = (
  chain: string,
  contents: string
): Result.Result<
  ReadonlyArray<{ readonly address: Address; readonly privateKey: Redacted.Redacted<Hex> }>,
  DevnetError.DevnetError
> =>
  Result.mapError(
    Result.map(
      Schema.decodeUnknownResult(Schema.fromJsonString(ConfigOut))(contents),
      (out) =>
        out.available_accounts.map((address, index) => ({
          address: address as Address,
          privateKey: Redacted.make(out.private_keys[index] as Hex)
        }))
    ),
    (cause) =>
      failure(
        chain,
        new DevnetError.ReadinessFailed({ process: "anvil", check: "config-out", description: cause.message })
      )
  )
