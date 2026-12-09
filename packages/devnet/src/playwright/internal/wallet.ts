/**
 * The test wallet's Node side: an EIP-1193 request handler over viem local accounts. It answers account and chain
 * methods itself, signs locally, sends transactions mined synchronously, queues requests for the test to approve in
 * manual mode, emits provider events through a callback, and forwards everything else to the current chain.
 * Playwright-free, so it is tested against anvil without a browser.
 *
 * @since 0.0.1
 */
import {
  createWalletClient,
  decodeErrorResult,
  formatTransactionReceipt,
  type Hex,
  http,
  keccak256,
  parseAbi,
  type PrivateKeyAccount,
  publicActions,
  type RpcTransactionReceipt,
  toHex,
  type TransactionReceipt
} from "viem"

/**
 * A chain the wallet can use.
 *
 * @internal
 */
export interface WalletChain {
  readonly name: string
  readonly chainId: number
  readonly rpcUrl: string
}

/**
 * A request waiting for the test's approval, in manual mode.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface WalletRequest {
  readonly id: number
  readonly method: string
  readonly params: unknown
  readonly origin: string
}

/**
 * One request as the wallet saw it: method, a params summary, the outcome and how long it took.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface WalletRequestLogEntry {
  readonly method: string
  readonly params: string
  readonly outcome: "result" | "error"
  readonly detail: string
  readonly durationMs: number
}

/**
 * An EIP-1193 provider error: what the page's `request` rejects with.
 */
interface ProviderError {
  readonly code: number
  readonly message: string
  readonly data?: unknown
}

/**
 * What the page receives for a request.
 *
 * @internal
 */
export type Envelope = { readonly result: unknown } | { readonly error: ProviderError }

/**
 * The provider events the wallet emits to every frame.
 *
 * @internal
 */
export type WalletEvent = "connect" | "disconnect" | "chainChanged" | "accountsChanged"

class RequestError extends Error {
  readonly code: number
  readonly data: unknown
  constructor(code: number, message: string, data?: unknown) {
    super(message)
    this.code = code
    this.data = data
  }
}

const errorAbi = parseAbi(["error Error(string)", "error Panic(uint256)"])

// The revert data in a viem error's cause chain, when the node returned some.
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

const revertReason = (data: Hex | undefined): string | undefined => {
  if (data === undefined || data.length < 10) return undefined
  try {
    const decoded = decodeErrorResult({ abi: errorAbi, data })
    return decoded.errorName === "Error" ? String(decoded.args[0]) : `${decoded.errorName}(${decoded.args.join(", ")})`
  } catch {
    return `custom error ${data.slice(0, 10)}`
  }
}

const summarize = (value: unknown) => {
  const text = JSON.stringify(value, (_key, field) => (typeof field === "bigint" ? field.toString() : field)) ?? ""
  return text.length > 200 ? `${text.slice(0, 200)}…` : text
}

// Methods a user approves in a real wallet: queued in manual mode.
const needsApproval = new Set([
  "eth_requestAccounts",
  "wallet_requestPermissions",
  "personal_sign",
  "eth_signTypedData_v4",
  "eth_sendTransaction",
  "wallet_sendCalls"
])

// Methods that need the dApp to be connected first (EIP-1193 4100).
const needsAuthorization = new Set(["personal_sign", "eth_signTypedData_v4", "eth_sendTransaction", "wallet_sendCalls"])

type Bigintish = string | number | bigint | undefined

const toBigint = (value: Bigintish) => (value === undefined ? undefined : BigInt(value))

/**
 * A wallet: its request handler and the test's controls.
 *
 * @internal
 */
export const makeWallet = (options: {
  readonly chains: ReadonlyArray<WalletChain>
  readonly chain: string
  readonly account: PrivateKeyAccount
  readonly approval: "auto" | "manual"
  readonly connected: boolean
  readonly emit: (event: WalletEvent, payload: unknown) => Promise<void>
}) => {
  let account = options.account
  let accounts: ReadonlyArray<PrivateKeyAccount> = [options.account]
  let connected = options.connected
  let current = options.chains.find((chain) => chain.name === options.chain) ?? options.chains[0]!
  const log: Array<WalletRequestLogEntry> = []
  const queue: Array<
    {
      readonly request: WalletRequest
      readonly resolve: (envelope: Envelope) => void
      readonly run: () => Promise<Envelope>
    }
  > = []
  const listeners = new Set<(request: WalletRequest) => void>()
  const calls = new Map<string, { readonly chainId: number; readonly hashes: ReadonlyArray<Hex> }>()
  let nextId = 0
  let lastRevert:
    | { readonly reason: string | undefined; readonly data: Hex | undefined; readonly message: string }
    | undefined

  const makeClient = () =>
    createWalletClient({ account, transport: http(current.rpcUrl, { retryCount: 0 }) }).extend(publicActions)
  // Rebuilt only when the test switches chain or account.
  let cached:
    | { readonly rpcUrl: string; readonly account: PrivateKeyAccount; readonly client: ReturnType<typeof makeClient> }
    | undefined
  const client = () => {
    if (cached === undefined || cached.rpcUrl !== current.rpcUrl || cached.account !== account) {
      cached = { rpcUrl: current.rpcUrl, account, client: makeClient() }
    }
    return cached.client
  }

  const rpc = async (method: string, params: unknown) => {
    const response = await fetch(current.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: params ?? [] })
    })
    const reply = (await response.json()) as { readonly result?: unknown; readonly error?: ProviderError }
    if (reply.error !== undefined) throw new RequestError(reply.error.code, reply.error.message, reply.error.data)
    return reply.result
  }

  const chainHex = () => toHex(current.chainId)

  const sendTransaction = async (request: {
    readonly to?: Hex | null
    readonly data?: Hex
    readonly value?: Bigintish
    readonly gas?: Bigintish
    readonly nonce?: Bigintish
  }): Promise<Hex> => {
    const wallet = client()
    let serialized: Hex
    try {
      const prepared = await wallet.prepareTransactionRequest({
        account,
        chain: null,
        to: request.to ?? undefined,
        data: request.data,
        value: toBigint(request.value),
        gas: toBigint(request.gas),
        nonce: request.nonce === undefined ? undefined : Number(request.nonce)
      } as never)
      serialized = await account.signTransaction({ ...prepared, chainId: current.chainId } as never)
    } catch (cause) {
      const data = revertData(cause)
      const reason = revertReason(data)
      const message = reason === undefined
        ? (cause as Error).message.split("\n")[0]!
        : `execution reverted: ${reason}`
      lastRevert = { reason, data, message }
      throw new RequestError(data === undefined ? -32603 : 3, message, data)
    }
    // Mined before the page sees the hash.
    const receipt = (await rpc("eth_sendRawTransactionSync", [serialized])) as RpcTransactionReceipt
    const formatted: TransactionReceipt = formatTransactionReceipt(receipt)
    if (formatted.status === "reverted") {
      lastRevert = { reason: undefined, data: undefined, message: `transaction ${formatted.transactionHash} reverted` }
    }
    return formatted.transactionHash
  }

  const handlers: Record<string, (params: ReadonlyArray<any>) => Promise<unknown>> = {
    eth_accounts: async () => (connected ? accounts.map((entry) => entry.address) : []),
    eth_requestAccounts: async () => {
      if (!connected) {
        connected = true
        await options.emit("connect", { chainId: chainHex() })
        await options.emit("accountsChanged", accounts.map((entry) => entry.address))
      }
      return accounts.map((entry) => entry.address)
    },
    eth_chainId: async () => chainHex(),
    net_version: async () => String(current.chainId),
    wallet_switchEthereumChain: async ([parameter]) => {
      const wanted = Number(BigInt((parameter as { readonly chainId: string }).chainId))
      const target = options.chains.find((chain) => chain.chainId === wanted)
      if (target === undefined) throw new RequestError(4902, `Unrecognized chain ID ${toHex(wanted)}.`)
      if (target !== current) {
        current = target
        await options.emit("chainChanged", chainHex())
      }
      return null
    },
    wallet_addEthereumChain: async ([parameter]) => {
      const wanted = Number(BigInt((parameter as { readonly chainId: string }).chainId))
      if (options.chains.some((chain) => chain.chainId === wanted)) return null
      throw new RequestError(4902, `Unrecognized chain ID ${toHex(wanted)}: the devnet has no such chain.`)
    },
    wallet_requestPermissions: async () => {
      await handlers["eth_requestAccounts"]!([])
      return [{ parentCapability: "eth_accounts", caveats: [] }]
    },
    wallet_getPermissions: async () => (connected ? [{ parentCapability: "eth_accounts", caveats: [] }] : []),
    wallet_revokePermissions: async () => {
      connected = false
      await options.emit("accountsChanged", [])
      return null
    },
    personal_sign: async ([message]) => account.signMessage({ message: { raw: message as Hex } }),
    eth_signTypedData_v4: async ([, typed]) =>
      account.signTypedData((typeof typed === "string" ? JSON.parse(typed) : typed) as never),
    eth_sendTransaction: async ([request]) => sendTransaction(request as never),
    wallet_getCapabilities: async () =>
      Object.fromEntries(options.chains.map((chain) => [toHex(chain.chainId), { atomic: { status: "unsupported" } }])),
    // EIP-5792 without atomicity: the calls are sent one after the other.
    wallet_sendCalls: async ([parameters]) => {
      const { calls: requested } = parameters as {
        readonly calls: ReadonlyArray<{ readonly to?: Hex; readonly data?: Hex; readonly value?: Bigintish }>
      }
      const hashes: Array<Hex> = []
      for (const entry of requested) hashes.push(await sendTransaction(entry))
      const id = keccak256(toHex(hashes.join("")))
      calls.set(id, { chainId: current.chainId, hashes })
      return { id }
    },
    wallet_getCallsStatus: async ([id]) => {
      const batch = calls.get(id as string)
      if (batch === undefined) throw new RequestError(5730, `Unknown bundle id ${String(id)}.`)
      const receipts = await Promise.all(
        batch.hashes.map((hash) => rpc("eth_getTransactionReceipt", [hash]))
      ) as ReadonlyArray<
        RpcTransactionReceipt
      >
      return {
        version: "2.0.0",
        id,
        chainId: toHex(batch.chainId),
        status: receipts.every((receipt) => receipt.status === "0x1") ? 200 : 500,
        atomic: false,
        receipts: receipts.map((receipt) => ({
          logs: receipt.logs,
          status: receipt.status,
          blockHash: receipt.blockHash,
          blockNumber: receipt.blockNumber,
          gasUsed: receipt.gasUsed,
          transactionHash: receipt.transactionHash
        }))
      }
    }
  }

  const run = async (method: string, params: ReadonlyArray<unknown>): Promise<Envelope> => {
    const started = performance.now()
    let envelope: Envelope
    try {
      if (needsAuthorization.has(method) && !connected) {
        throw new RequestError(4100, "The requested account and/or method has not been authorized by the user.")
      }
      const handler = handlers[method]
      if (handler !== undefined) envelope = { result: await handler(params) }
      else if (method === "eth_sign" || method.startsWith("wallet_")) {
        throw new RequestError(4200, `The devnet wallet does not support ${method}.`)
      } else envelope = { result: await rpc(method, params) }
    } catch (error) {
      envelope = error instanceof RequestError
        ? { error: { code: error.code, message: error.message, data: error.data } }
        : { error: { code: -32603, message: error instanceof Error ? error.message : String(error) } }
    }
    log.push({
      method,
      params: summarize(params),
      outcome: "result" in envelope ? "result" : "error",
      detail: "result" in envelope ? summarize(envelope.result) : `${envelope.error.code} ${envelope.error.message}`,
      durationMs: Math.round(performance.now() - started)
    })
    if (log.length > 200) log.shift()
    return envelope
  }

  const handle = (origin: string, call: { readonly method: string; readonly params?: unknown }): Promise<Envelope> => {
    const params = Array.isArray(call.params) ? call.params : call.params === undefined ? [] : [call.params]
    const asksAgain = call.method === "eth_requestAccounts" && connected
    if (options.approval === "auto" || !needsApproval.has(call.method) || asksAgain) return run(call.method, params)
    const request: WalletRequest = { id: nextId++, method: call.method, params, origin }
    return new Promise((resolve) => {
      queue.push({ request, resolve, run: () => run(call.method, params) })
      for (const listener of listeners) listener(request)
    })
  }

  const take = (request: WalletRequest | undefined) => {
    const index = request === undefined ? 0 : queue.findIndex((entry) => entry.request.id === request.id)
    const [entry] = index === -1 ? [] : queue.splice(index, 1)
    if (entry === undefined) {
      throw new Error(
        request === undefined
          ? "devnet wallet: no request is pending"
          : `devnet wallet: request ${request.id} is not pending`
      )
    }
    return entry
  }

  const matches = (request: WalletRequest, filter: { readonly method?: string | RegExp | undefined }) =>
    filter.method === undefined ||
    (typeof filter.method === "string" ? request.method === filter.method : filter.method.test(request.method))

  return {
    handle,
    get account() {
      return account
    },
    get chain() {
      return current.name
    },
    get requests(): ReadonlyArray<WalletRequestLogEntry> {
      return [...log]
    },
    get lastRevert() {
      return lastRevert
    },
    switchChain: async (name: string) => {
      const target = options.chains.find((chain) => chain.name === name)
      if (target === undefined) throw new Error(`devnet wallet: no chain "${name}"`)
      if (target === current) return
      current = target
      await options.emit("chainChanged", chainHex())
    },
    setAccounts: async (next: ReadonlyArray<PrivateKeyAccount>) => {
      if (next.length === 0) throw new Error("devnet wallet: setAccounts needs at least one account")
      accounts = next
      account = next[0]!
      if (connected) await options.emit("accountsChanged", accounts.map((entry) => entry.address))
    },
    disconnect: async () => {
      connected = false
      await options.emit("disconnect", { code: 4900, message: "The provider is disconnected from all chains." })
      await options.emit("accountsChanged", [])
    },
    pending: (): ReadonlyArray<WalletRequest> => queue.map((entry) => entry.request),
    waitForRequest: (filter: { readonly method?: string | RegExp | undefined }, timeoutMs: number) =>
      new Promise<WalletRequest>((resolve, reject) => {
        const waiting = queue.find((entry) => matches(entry.request, filter))
        if (waiting !== undefined) return resolve(waiting.request)
        const listener = (request: WalletRequest) => {
          if (!matches(request, filter)) return
          clearTimeout(timer)
          listeners.delete(listener)
          resolve(request)
        }
        const timer = setTimeout(() => {
          listeners.delete(listener)
          const pending = queue.map((entry) => `${entry.request.id}: ${entry.request.method}`).join(", ") || "none"
          reject(
            new Error(
              `devnet wallet: no ${String(filter.method ?? "request")} within ${timeoutMs} ms (pending: ${pending})`
            )
          )
        }, timeoutMs)
        listeners.add(listener)
      }),
    approve: async (request?: WalletRequest): Promise<unknown> => {
      const entry = take(request)
      const envelope = await entry.run()
      entry.resolve(envelope)
      if ("error" in envelope) {
        throw new Error(`devnet wallet: ${entry.request.method} failed: ${envelope.error.message}`)
      }
      return envelope.result
    },
    reject: async (request?: WalletRequest, error?: { readonly code?: number; readonly message?: string }) => {
      const entry = take(request)
      const rejection = { code: error?.code ?? 4001, message: error?.message ?? "User rejected the request." }
      log.push({
        method: entry.request.method,
        params: summarize(entry.request.params),
        outcome: "error",
        detail: `${rejection.code} ${rejection.message}`,
        durationMs: 0
      })
      if (log.length > 200) log.shift()
      entry.resolve({ error: rejection })
    }
  }
}
