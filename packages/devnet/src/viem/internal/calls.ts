/**
 * The EIP-5792 half of devnet's wallets (`createDevnetWallet` and the Playwright test wallet): capabilities, bundles
 * run in order (atomically inside an `evm_snapshot` reverted on failure), their status, and signing and sending one
 * transaction from a local account with the receipt in the same request.
 *
 * @since 0.0.1
 */
import {
  type Address,
  type Chain,
  type Client,
  decodeErrorResult,
  type Hex,
  type LocalAccount,
  parseAbi,
  type RpcTransactionReceipt,
  toHex,
  type Transport
} from "viem"
import { prepareTransactionRequest } from "viem/actions"

/**
 * An EIP-1193 provider error: what a wallet's `request` rejects with.
 *
 * @internal
 */
export class ProviderError extends Error {
  readonly code: number
  readonly data: unknown
  constructor(code: number, message: string, data?: unknown) {
    super(message)
    this.code = code
    this.data = data
  }
}

const errorAbi = parseAbi(["error Error(string)", "error Panic(uint256)"])

// The revert data in an error's cause chain, when the node returned some.
const revertData = (error: unknown): Hex | undefined => {
  for (
    let current = error as { readonly data?: unknown; readonly cause?: unknown } | undefined;
    current !== undefined;
  ) {
    if (typeof current.data === "string" && /^0x[0-9a-fA-F]*$/.test(current.data)) return current.data as Hex
    current = current.cause as typeof current
  }
  return undefined
}

/**
 * Decodes `Error(string)` and `Panic(uint256)`; other revert data is named by its selector.
 *
 * @internal
 */
export const revertReason = (data: Hex | undefined): string | undefined => {
  if (data === undefined || data.length < 10) return undefined
  try {
    const decoded = decodeErrorResult({ abi: errorAbi, data })
    return decoded.errorName === "Error" ? String(decoded.args[0]) : `${decoded.errorName}(${decoded.args.join(", ")})`
  } catch {
    return `custom error ${data.slice(0, 10)}`
  }
}

/**
 * A transaction request as a wallet receives it: JSON-RPC quantities as hex (numbers and decimal strings pass too).
 *
 * @internal
 */
export interface TransactionParams {
  readonly from?: Address | undefined
  readonly to?: Address | null | undefined
  readonly data?: Hex | undefined
  readonly value?: string | number | bigint | undefined
  readonly gas?: string | number | bigint | undefined
  readonly nonce?: string | number | bigint | undefined
  readonly gasPrice?: string | number | bigint | undefined
  readonly maxFeePerGas?: string | number | bigint | undefined
  readonly maxPriorityFeePerGas?: string | number | bigint | undefined
}

const quantity = (value: string | number | bigint | undefined) => (value === undefined ? undefined : BigInt(value))

/**
 * Prepares `params` with `client` (estimating what it leaves out), signs it with `account` and sends it with
 * `eth_sendRawTransactionSync`, so the receipt comes back mined; a mined revert is a receipt with status `0x0`.
 *
 * **Gotchas**
 *
 * A call that reverts fails the estimate and throws a `ProviderError` with code 3 and the revert data, before
 * anything is sent. Needs a node that mines on its own (automine or interval mining).
 *
 * @internal
 */
export const submitTransaction = async (
  client: Client<Transport, Chain | undefined>,
  account: LocalAccount,
  params: TransactionParams
): Promise<RpcTransactionReceipt> => {
  let serialized: Hex
  try {
    const prepared = await prepareTransactionRequest(client, {
      account,
      chain: client.chain,
      to: params.to ?? undefined,
      data: params.data,
      value: quantity(params.value),
      gas: quantity(params.gas),
      nonce: params.nonce === undefined ? undefined : Number(params.nonce),
      gasPrice: quantity(params.gasPrice),
      maxFeePerGas: quantity(params.maxFeePerGas),
      maxPriorityFeePerGas: quantity(params.maxPriorityFeePerGas)
    } as never)
    // The chain's serializer: Tempo's 0x76 transactions (and other families' types) are not viem's defaults.
    serialized = await account.signTransaction(
      prepared as never,
      { serializer: client.chain?.serializers?.transaction } as never
    )
  } catch (cause) {
    const data = revertData(cause)
    const reason = revertReason(data)
    const message = reason === undefined ? (cause as Error).message.split("\n")[0]! : `execution reverted: ${reason}`
    throw new ProviderError(data === undefined ? -32603 : 3, message, data)
  }
  try {
    return await client.request({ method: "eth_sendRawTransactionSync", params: [serialized] } as never)
  } catch (cause) {
    // The node's own error code (a nonce too low, an underpriced fee), as the app would get it from a wallet.
    let current = cause as { readonly code?: unknown; readonly details?: unknown; readonly cause?: unknown } | undefined
    while (current !== undefined && typeof current.code !== "number") current = current.cause as typeof current
    if (current === undefined) throw cause
    throw new ProviderError(current.code as number, String(current.details ?? (cause as Error).message))
  }
}

/**
 * Runs promises one after the other: a wallet answers one send at a time, so an atomic bundle's snapshot never
 * spans another send of the same wallet.
 *
 * @internal
 */
export const makeSerial = () => {
  let last: Promise<unknown> = Promise.resolve()
  return <A>(f: () => Promise<A>): Promise<A> => {
    const run = last.then(f)
    last = run.catch(() => undefined)
    return run
  }
}

/**
 * The EIP-5792 settings of a wallet.
 *
 * @internal
 */
export interface CallsOptions {
  /** Whether bundles run atomically and `wallet_getCapabilities` says so. */
  readonly atomic: boolean
  /** Whether it reports and accepts ERC-7677's `paymasterService` (the account still pays). */
  readonly paymaster: boolean
  readonly address: () => Address
  /** The chain the wallet is on, as it reports it. */
  readonly chainId: () => number
  /** Every chain `wallet_getCapabilities` reports. */
  readonly chainIds: () => ReadonlyArray<number>
  /** Sends one call of a bundle; throws a `ProviderError` with code 3 when it would revert. */
  readonly send: (call: TransactionParams) => Promise<RpcTransactionReceipt>
  /** A request to the node of the current chain (`evm_snapshot`, `evm_revert`). */
  readonly node: (method: string, params: ReadonlyArray<unknown>) => Promise<unknown>
  /** Runs a send after the wallet's other sends; see `makeSerial`. */
  readonly serial: <A>(f: () => Promise<A>) => Promise<A>
}

interface Capability {
  readonly optional?: boolean | undefined
}

interface SendCallsParams {
  readonly version?: string | undefined
  readonly id?: string | undefined
  readonly from?: Address | undefined
  readonly chainId?: Hex | undefined
  readonly atomicRequired?: boolean | undefined
  readonly calls: ReadonlyArray<
    TransactionParams & { readonly capabilities?: Readonly<Record<string, Capability>> | undefined }
  >
  readonly capabilities?: Readonly<Record<string, Capability>> | undefined
}

interface Bundle {
  readonly chainId: number
  readonly status: 200 | 400 | 500 | 600
  readonly receipts: ReadonlyArray<RpcTransactionReceipt>
}

/**
 * The receipt fields EIP-5792 reports.
 *
 * @internal
 */
export const callReceipt = (receipt: RpcTransactionReceipt) => ({
  logs: receipt.logs.map((log) => ({ address: log.address, data: log.data, topics: log.topics })),
  status: receipt.status,
  blockHash: receipt.blockHash,
  blockNumber: receipt.blockNumber,
  gasUsed: receipt.gasUsed,
  transactionHash: receipt.transactionHash
})

/**
 * The EIP-5792 methods of a wallet: `wallet_getCapabilities`, `wallet_sendCalls` (v2), `wallet_getCallsStatus` and
 * `wallet_showCallsStatus`.
 *
 * **Details**
 *
 * A bundle is sent before `wallet_sendCalls` answers, one transaction per call in order, so its status is final at
 * once. Atomic: it runs inside an `evm_snapshot`; when a call would revert, or reverts, the snapshot is reverted and
 * the status is 500 with no receipts. Not atomic: it stops at the first failure and reports what was mined (600 when
 * some calls succeeded, 500 when the only mined call reverted, 400 when nothing was mined).
 *
 * @internal
 */
export const makeCallsHandlers = (options: CallsOptions) => {
  const bundles = new Map<string, Bundle>()

  const supports = (name: string) => name === "paymasterService" && options.paymaster
  const checkCapabilities = (capabilities: Readonly<Record<string, Capability>> | undefined) => {
    for (const [name, capability] of Object.entries(capabilities ?? {})) {
      if (!supports(name) && capability?.optional !== true) {
        throw new ProviderError(5700, `The wallet does not support the capability ${name}.`)
      }
    }
  }

  const run = async (calls: SendCallsParams["calls"]) => {
    const snapshot = options.atomic ? await options.node("evm_snapshot", []) : undefined
    const receipts: Array<RpcTransactionReceipt> = []
    try {
      for (const call of calls) {
        let receipt: RpcTransactionReceipt
        try {
          receipt = await options.send(call)
        } catch (error) {
          if (error instanceof ProviderError && error.code === 3) break
          throw error
        }
        receipts.push(receipt)
        if (receipt.status !== "0x1") break
      }
    } catch (error) {
      if (snapshot !== undefined) await options.node("evm_revert", [snapshot])
      throw error
    }
    const succeeded = receipts.filter((receipt) => receipt.status === "0x1").length
    if (succeeded === calls.length) return { status: 200, receipts } as const
    if (snapshot !== undefined) {
      await options.node("evm_revert", [snapshot])
      return { status: 500, receipts: [] } as const
    }
    if (succeeded > 0) return { status: 600, receipts } as const
    return { status: receipts.length === 0 ? 400 : 500, receipts } as const
  }

  const known = (id: unknown) => {
    const bundle = bundles.get(String(id))
    if (bundle === undefined) throw new ProviderError(5730, `Unknown bundle id ${String(id)}.`)
    return bundle
  }

  return {
    wallet_getCapabilities: async ([, chainIds]: ReadonlyArray<unknown>) => {
      const wanted = (chainIds as ReadonlyArray<Hex> | undefined)?.map((id) => Number(BigInt(id)))
      return Object.fromEntries(
        options.chainIds().filter((id) => wanted === undefined || wanted.includes(id)).map((id) => [toHex(id), {
          atomic: { status: options.atomic ? "supported" : "unsupported" },
          ...(options.paymaster ? { paymasterService: { supported: true } } : {})
        }])
      )
    },
    wallet_sendCalls: async ([parameters]: ReadonlyArray<unknown>) => {
      const request = parameters as SendCallsParams
      const chainId = options.chainId()
      if (request.chainId !== undefined && Number(BigInt(request.chainId)) !== chainId) {
        throw new ProviderError(5710, `The wallet is on chain ${toHex(chainId)}, not ${request.chainId}.`)
      }
      if (request.from !== undefined && request.from.toLowerCase() !== options.address().toLowerCase()) {
        throw new ProviderError(4100, `The wallet has no account ${request.from}.`)
      }
      checkCapabilities(request.capabilities)
      for (const call of request.calls) checkCapabilities(call.capabilities)
      if (request.atomicRequired === true && !options.atomic) {
        throw new ProviderError(5760, "The wallet does not send atomic bundles.")
      }
      if (request.id !== undefined && bundles.has(request.id)) {
        throw new ProviderError(5720, `A bundle with id ${request.id} was already sent.`)
      }
      const id = request.id ?? toHex(crypto.getRandomValues(new Uint8Array(32)))

      const outcome = await options.serial(() => run(request.calls))
      bundles.set(id, { chainId, ...outcome })
      return { id }
    },
    wallet_getCallsStatus: async ([id]: ReadonlyArray<unknown>) => {
      const bundle = known(id)
      return {
        version: "2.0.0",
        id,
        chainId: toHex(bundle.chainId),
        atomic: options.atomic,
        status: bundle.status,
        receipts: bundle.receipts.map(callReceipt)
      }
    },
    wallet_showCallsStatus: async ([id]: ReadonlyArray<unknown>) => {
      known(id)
      return null
    }
  }
}
