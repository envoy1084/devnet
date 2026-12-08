/**
 * Sending user operations and deploying accounts on an `aa` chain.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import {
  type Abi,
  type Address,
  type Client,
  concat,
  decodeErrorResult,
  type Hash,
  type Hex,
  keccak256,
  type SignedAuthorization,
  toHex,
  type TransactionReceipt
} from "viem"
import type { BundlerClient, SmartAccount, UserOperationReceipt } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import type * as Chain from "../../../effect/Chain.ts"
import * as DevnetError from "../../../effect/DevnetError.ts"
import { impersonate } from "../../../viem/actions/impersonation.ts"
import { send } from "../../../viem/actions/send.ts"
import { request } from "../../../viem/internal/request.ts"
import { getAbiRegistry } from "../../../viem/registry.ts"

/** The key that sends `deploy`'s EIP-7702 delegations, so the owner's nonce is not used by the transaction. */
const relayer = privateKeyToAccount(keccak256(toHex("devnet/aa/relayer")))

/** @internal */
export type Sponsor = boolean | { readonly policy?: string | undefined } | { readonly token: Address }

/** @internal */
export interface SendOptions {
  readonly account: SmartAccount
  readonly calls: ReadonlyArray<
    { readonly to: Address; readonly value?: bigint | undefined; readonly data?: Hex | undefined }
  >
  readonly sponsor?: Sponsor | undefined
  /** `"auto"` (the default) signs one when a 7702 account's owner is not delegated to its implementation yet. */
  readonly authorization?: "auto" | SignedAuthorization | undefined
  /** Resolve with a reverted operation's receipt instead of failing with `UserOperationReverted`. */
  readonly allowFailure?: boolean | undefined
  /** Fixed gas limits: with `callGasLimit`, `verificationGasLimit` and `preVerificationGas`, nothing is estimated. */
  readonly gas?: Readonly<Partial<Record<GasField, bigint>>> | undefined
}

type GasField =
  | "callGasLimit"
  | "verificationGasLimit"
  | "preVerificationGas"
  | "paymasterVerificationGasLimit"
  | "paymasterPostOpGasLimit"

interface Delegated {
  readonly authorization?: {
    readonly account: { readonly address: Address; readonly signAuthorization?: unknown }
    readonly address: Address
  } | undefined
}

// The owner and implementation of a 7702 account that is not delegated yet; undefined otherwise.
const pendingDelegation = async (client: Client, account: SmartAccount) => {
  const authorization = (account as Delegated).authorization
  if (authorization === undefined) return undefined
  const code = await request<Hex>(client, "eth_getCode", [authorization.account.address, "latest"])
  return code.toLowerCase() === concat(["0xef0100", authorization.address]).toLowerCase() ? undefined : authorization
}

const signDelegation = async (client: Client, authorization: NonNullable<Delegated["authorization"]>) => {
  const owner = authorization.account as unknown as {
    readonly address: Address
    readonly signAuthorization: (
      parameters: { chainId: number; contractAddress: Address; nonce: number }
    ) => Promise<SignedAuthorization>
  }
  const nonce = await request<Hex>(client, "eth_getTransactionCount", [owner.address, "pending"])
  return owner.signAuthorization({
    chainId: client.chain!.id,
    contractAddress: authorization.address,
    nonce: Number(nonce)
  })
}

const decodeReason = (client: Client, data: Hex | undefined): string | undefined => {
  if (data === undefined || data === "0x") return undefined
  for (const abi of [getAbiRegistry(client).errors() as Abi, [] as Abi]) {
    try {
      const decoded = decodeErrorResult({ abi, data })
      return `${decoded.errorName}(${(decoded.args ?? []).map(String).join(", ")})`
    } catch {
      // Not an error this ABI declares: try the next.
    }
  }
  return undefined
}

/**
 * `sendUserOperation` and `deploy` for one chain.
 *
 * @internal
 */
export const userOperations = (input: {
  readonly chain: Chain.Handle<string, any>
  /** The chain's bundler client; `undefined` with `bundler: "none"`. */
  readonly client:
    | ((options: { readonly account: SmartAccount; readonly sponsor?: Sponsor | undefined }) => BundlerClient)
    | undefined
  readonly flush: Effect.Effect<void, DevnetError.DevnetError>
  readonly senderCreators: Readonly<Record<string, Address>>
}) => {
  const { chain } = input
  const client = chain.client as Client

  const sendUserOperation = Effect.fnUntraced(function*(options: SendOptions) {
    if (input.client === undefined) {
      return yield* new DevnetError.DevnetError({
        module: "aa",
        method: "sendUserOperation",
        chain: chain.name,
        reason: new DevnetError.Unsupported({ capability: "sendUserOperation", engine: "aa with bundler: \"none\"" })
      })
    }
    const bundler = input.client({ account: options.account, sponsor: options.sponsor })
    const hash = yield* chain.use(async () => {
      const authorization = options.authorization === undefined || options.authorization === "auto"
        ? await pendingDelegation(client, options.account).then((pending) =>
          pending === undefined ? undefined : signDelegation(client, pending)
        )
        : options.authorization
      return bundler.sendUserOperation({
        account: options.account,
        calls: options.calls as never,
        ...options.gas,
        ...(authorization === undefined ? {} : { authorization })
      } as never) as Promise<Hash>
    })
    yield* input.flush
    const receipt: UserOperationReceipt = yield* chain.use(() =>
      bundler.waitForUserOperationReceipt({ hash, pollingInterval: 50 })
    )
    if (!receipt.success && options.allowFailure !== true) {
      return yield* new DevnetError.DevnetError({
        module: "aa",
        method: "sendUserOperation",
        chain: chain.name,
        reason: new DevnetError.UserOperationReverted({
          userOpHash: hash,
          transactionHash: receipt.receipt.transactionHash,
          reason: receipt.reason,
          decoded: decodeReason(client, receipt.reason as Hex | undefined)
        })
      })
    }
    return { hash, receipt }
  })

  const deploy = (account: SmartAccount): Effect.Effect<TransactionReceipt | undefined, DevnetError.DevnetError> =>
    chain.use(async () => {
      const address = await account.getAddress()
      const delegation = await pendingDelegation(client, account)
      if (delegation !== undefined) {
        // A 7702 account: a type-4 transaction from devnet's relayer carries the owner's authorization.
        await request(client, "anvil_setBalance", [relayer.address, "0x8ac7230489e80000"])
        const sent = await send(client, {
          account: relayer,
          to: delegation.account.address,
          data: "0x",
          authorizationList: [await signDelegation(client, delegation)],
          type: "eip7702"
        } as never)
        return sent.receipt
      }
      if ((await request<Hex>(client, "eth_getCode", [address, "latest"])) !== "0x") return undefined
      const { factory, factoryData } = await account.getFactoryArgs()
      if (factory === undefined || factoryData === undefined) return undefined
      // The factory call as the EntryPoint's SenderCreator makes it: some factories (SimpleAccount from v0.8) accept
      // no other caller.
      const senderCreator = input.senderCreators[account.entryPoint.version]!
      const balance = await request<Hex>(client, "eth_getBalance", [senderCreator, "latest"])
      const impersonated = await impersonate(client, { address: senderCreator })
      try {
        await request(client, "anvil_setBalance", [senderCreator, "0x8ac7230489e80000"])
        const sent = await send(client, { account: senderCreator, to: factory, data: factoryData })
        return sent.receipt
      } finally {
        await request(client, "anvil_setBalance", [senderCreator, balance])
        await impersonated.stop()
      }
    })

  return { sendUserOperation, deploy }
}

/** @internal */
export type UserOperations = ReturnType<typeof userOperations>
