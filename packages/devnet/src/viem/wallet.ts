/**
 * A wallet for one local account on a devnet chain, as an app would see an injected one: an EIP-1193 provider that
 * signs and sends as the account and serves EIP-5792 (`wallet_sendCalls`, `wallet_getCallsStatus`,
 * `wallet_getCapabilities`, `wallet_showCallsStatus`), which anvil does not.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Chain,
  type Client,
  createWalletClient,
  custom,
  type CustomTransport,
  type EIP1193Provider,
  type Hex,
  type JsonRpcAccount,
  type LocalAccount,
  toHex,
  type Transport,
  type WalletClient
} from "viem"

import {
  makeCallsHandlers,
  makeSerial,
  ProviderError,
  submitTransaction,
  type TransactionParams
} from "./internal/calls.ts"

/**
 * The options of `createDevnetWallet`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DevnetWalletOptions {
  /**
   * Whether bundles are atomic: all their calls or none. `wallet_getCapabilities` reports `atomic` as `"supported"`
   * or `"unsupported"`, and `atomicRequired` bundles fail with 5760 without it. `false` by default.
   */
  readonly atomic?: boolean | undefined
  /**
   * Whether `wallet_getCapabilities` reports ERC-7677's `paymasterService` and `wallet_sendCalls` accepts it. The
   * account still pays the gas. `false` by default.
   */
  readonly paymaster?: boolean | undefined
  /** The chain id the wallet reports; the chain's own by default. It refuses to switch to any other. */
  readonly chainId?: number | undefined
  /**
   * Approves this many sends (`eth_sendTransaction` or `wallet_sendCalls` requests), then rejects every later one
   * with 4001, as a user who stops approving would. Unlimited by default.
   */
  readonly rejectAfter?: number | undefined
}

/**
 * A devnet wallet: its EIP-1193 provider, a viem transport and wallet client over it, and the methods it was asked.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DevnetWallet {
  /** The account the wallet signs with. */
  readonly account: LocalAccount
  readonly provider: EIP1193Provider
  /** `custom(provider)`: pass it to `createWalletClient`, wagmi's connectors or your app's own client. */
  readonly transport: CustomTransport
  /**
   * A wallet client over `transport` whose account is the address only, so viem sends every request through the
   * wallet instead of signing locally.
   */
  readonly client: WalletClient<CustomTransport, Chain, JsonRpcAccount>
  /**
   * The method of every request the wallet received, oldest first. The array is live: a reference taken before a
   * send (`const { requests } = wallet`) shows the requests made after it.
   */
  readonly requests: ReadonlyArray<string>
}

/**
 * Creates a wallet for `account` that sends through `client`'s node.
 *
 * **Details**
 *
 * The wallet signs locally and sends with `eth_sendRawTransactionSync`, so a send answers once it is mined. It
 * answers `eth_accounts`, `eth_chainId`, `personal_sign`, `eth_signTypedData_v4`, `eth_sendTransaction` and the
 * EIP-5792 methods itself, refuses `eth_sign` and other `wallet_*` methods with 4200, and forwards the rest to the
 * node. `wallet_sendCalls` sends the bundle, one transaction per call in order, before it answers, so its status is
 * final at once and viem's `waitForCallsStatus` returns without polling. An atomic bundle runs inside an
 * `evm_snapshot` and is reverted when a call reverts: status 500, no receipts, no state change. A bundle that is
 * not atomic stops at the first failure and keeps what was mined (600, or 500 or 400 when nothing succeeded).
 *
 * **Gotchas**
 *
 * The node must mine on its own (automine, the default, or interval mining). A failed atomic bundle reverts
 * everything mined since it started: the wallet runs its own sends one at a time, but sends from other clients to
 * the chain meanwhile are reverted too. Each atomic bundle that succeeds leaves its `evm_snapshot` id unused.
 *
 * **Example** (Sending an atomic bundle with viem)
 *
 * ```ts
 * import { createDevnetWallet } from "devnet/viem"
 *
 * const wallet = createDevnetWallet(client, { account, atomic: true })
 * const { id } = await wallet.client.sendCalls({ calls: [{ to: alice, value: 1n }, { to: bob, value: 2n }] })
 * const { status } = await wallet.client.waitForCallsStatus({ id })
 * // status === "success"
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const createDevnetWallet = (
  client: Client<Transport, Chain>,
  parameters: DevnetWalletOptions & { readonly account: LocalAccount }
): DevnetWallet => {
  const { account } = parameters
  const chainId = parameters.chainId ?? client.chain.id
  const requests: Array<string> = []
  const serial = makeSerial()
  let approved = 0

  const node = (method: string, params: ReadonlyArray<unknown>) => client.request({ method, params } as never)
  const send = (params: TransactionParams) => submitTransaction(client, account, params)
  const calls = makeCallsHandlers({
    atomic: parameters.atomic ?? false,
    paymaster: parameters.paymaster ?? false,
    address: () => account.address,
    chainId: () => chainId,
    chainIds: () => [chainId],
    send,
    node,
    serial
  })
  const approve = () => {
    if (parameters.rejectAfter !== undefined && approved >= parameters.rejectAfter) {
      throw new ProviderError(4001, "User rejected the request.")
    }
    approved++
  }
  const checkFrom = (from: unknown) => {
    if (typeof from === "string" && from.toLowerCase() !== account.address.toLowerCase()) {
      throw new ProviderError(4100, `The wallet has no account ${from}.`)
    }
  }

  const handlers: Record<string, (params: ReadonlyArray<any>) => Promise<unknown>> = {
    eth_accounts: async () => [account.address],
    eth_requestAccounts: async () => [account.address],
    eth_chainId: async () => toHex(chainId),
    wallet_switchEthereumChain: async ([parameter]) => {
      if (Number(BigInt((parameter as { readonly chainId: Hex }).chainId)) === chainId) return null
      throw new ProviderError(4902, `The wallet stays on chain ${toHex(chainId)}.`)
    },
    personal_sign: async ([message, address]) => {
      checkFrom(address)
      return account.signMessage({ message: { raw: message as Hex } })
    },
    eth_signTypedData_v4: async ([address, typed]) => {
      checkFrom(address)
      return account.signTypedData((typeof typed === "string" ? JSON.parse(typed) : typed) as never)
    },
    eth_sendTransaction: async ([request]) => {
      checkFrom((request as TransactionParams).from)
      approve()
      const receipt = await serial(() => send(request as TransactionParams))
      return receipt.transactionHash
    },
    ...calls,
    wallet_sendCalls: async (params) => {
      approve()
      return calls.wallet_sendCalls(params)
    }
  }

  const provider: EIP1193Provider = {
    request: (async ({ method, params }: { readonly method: string; readonly params?: unknown }) => {
      requests.push(method)
      const handler = handlers[method]
      if (handler !== undefined) return handler((params ?? []) as ReadonlyArray<unknown>)
      if (method === "eth_sign" || method.startsWith("wallet_")) {
        throw new ProviderError(4200, `The devnet wallet does not support ${method}.`)
      }
      return node(method, (params ?? []) as ReadonlyArray<unknown>)
    }) as EIP1193Provider["request"],
    // The wallet never changes account or chain, so it has no events to emit.
    on: () => undefined,
    removeListener: () => undefined
  }
  const transport = custom(provider, { retryCount: 0 })

  return {
    account,
    provider,
    transport,
    client: createWalletClient({ account: account.address, chain: client.chain, transport }),
    requests
  }
}
