/**
 * Traces and revert decoding as effects on a chain: the decoded call trees of `devnet/viem`, and `formatTrace` to
 * print them.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Abi, BlockTag, Hash, RpcStateOverride, TransactionRequest } from "viem"

import { type CallTrace, formatTrace, traceCall, traceTransaction } from "../viem/actions/tracing.ts"
import { type DecodedRevert, decodeRevert as decodeRevertPromise } from "../viem/decode.ts"
import type { SignatureLookup } from "../viem/signatures.ts"
import type * as Chain from "./Chain.ts"
import type * as DevnetError from "./DevnetError.ts"

/**
 * The decoded call tree of a mined transaction.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const transaction = (
  chain: Chain.Handle<string, any>,
  hash: Hash,
  options?: { readonly abis?: ReadonlyArray<Abi> | undefined }
): Effect.Effect<CallTrace, DevnetError.DevnetError> =>
  chain.use((client) => traceTransaction(client, { hash, abis: options?.abis }))

/**
 * The decoded call tree of a call run on the chain's state, without mining it.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const call = (
  chain: Chain.Handle<string, any>,
  parameters: {
    readonly request: TransactionRequest
    readonly block?: BlockTag | bigint | undefined
    readonly stateOverride?: RpcStateOverride | undefined
    readonly abis?: ReadonlyArray<Abi> | undefined
  }
): Effect.Effect<CallTrace, DevnetError.DevnetError> => chain.use((client) => traceCall(client, parameters))

/**
 * Decodes the revert in an error (a `DevnetError` too) or revert data, with the chain's registry; `None` when there
 * is no revert data. Offline unless `lookup` is passed.
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const decodeRevert = (
  chain: Chain.Handle<string, any>,
  errorOrData: unknown,
  options?: {
    readonly abis?: ReadonlyArray<Abi> | undefined
    readonly lookup?: SignatureLookup | undefined
  }
): Effect.Effect<Option.Option<DecodedRevert>, DevnetError.DevnetError> =>
  Effect.map(
    chain.use((client) => decodeRevertPromise(errorOrData, { client, ...options })),
    Option.fromNullishOr
  )

/**
 * Prints a trace as a tree; see `formatTrace` in `devnet/viem`.
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const format: (
  trace: CallTrace,
  options?: {
    readonly gas?: boolean | undefined
    readonly logs?: boolean | undefined
    readonly maxDepth?: number | undefined
  }
) => string = formatTrace
