/**
 * The test wallet's Node side: an EIP-1193 request handler over viem local accounts. It answers account and chain
 * methods itself, signs locally, sends transactions mined synchronously, serves EIP-5792 bundles (with
 * `createDevnetWallet`'s implementation), queues requests for the test to approve in manual mode, emits provider
 * events through a callback, and forwards everything else to the current chain.
 * Playwright-free, so it is tested against anvil without a browser.
 *
 * @since 0.0.1
 */
import { createWalletClient, type Hex, http, type PrivateKeyAccount, publicActions, toHex } from "viem"

import {
  makeCallsHandlers,
  makeSerial,
  ProviderError,
  revertReason,
  submitTransaction,
  type TransactionParams
} from "../../viem/internal/calls.ts"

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
 * What the page receives for a request.
 *
 * @internal
 */
export type Envelope =
  | { readonly result: unknown }
  | { readonly error: { readonly code: number; readonly message: string; readonly data?: unknown } }

/**
 * The provider events the wallet emits to every frame.
 *
 * @internal
 */
export type WalletEvent = "connect" | "disconnect" | "chainChanged" | "accountsChanged"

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
  /** Whether EIP-5792 bundles are atomic; see `makeCallsHandlers`. `false` by default. */
  readonly atomic?: boolean | undefined
  /** Whether the wallet reports and accepts ERC-7677's `paymasterService`. `false` by default. */
  readonly paymaster?: boolean | undefined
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
  let nextId = 0
  let lastRevert:
    | { readonly reason: string | undefined; readonly data: Hex | undefined; readonly message: string }
    | undefined

  const makeClient = () =>
    createWalletClient({ account, transport: http(current.rpcUrl, { retryCount: 0, maxResponseBodySize: false }) })
      .extend(publicActions)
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
    const reply = (await response.json()) as {
      readonly result?: unknown
      readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown }
    }
    if (reply.error !== undefined) throw new ProviderError(reply.error.code, reply.error.message, reply.error.data)
    return reply.result
  }

  const chainHex = () => toHex(current.chainId)

  // A revert before sending or a mined one, kept for the failure report.
  const submit = async (request: TransactionParams) => {
    try {
      const receipt = await submitTransaction(client(), account, request)
      if (receipt.status !== "0x1") {
        lastRevert = { reason: undefined, data: undefined, message: `transaction ${receipt.transactionHash} reverted` }
      }
      return receipt
    } catch (error) {
      if (error instanceof ProviderError && error.code === 3) {
        const data = error.data as Hex | undefined
        lastRevert = { reason: revertReason(data), data, message: error.message }
      }
      throw error
    }
  }
  const serial = makeSerial()
  const calls = makeCallsHandlers({
    atomic: options.atomic ?? false,
    paymaster: options.paymaster ?? false,
    address: () => account.address,
    chainId: () => current.chainId,
    chainIds: () => options.chains.map((chain) => chain.chainId),
    send: submit,
    node: rpc,
    serial
  })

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
      if (target === undefined) throw new ProviderError(4902, `Unrecognized chain ID ${toHex(wanted)}.`)
      if (target !== current) {
        current = target
        await options.emit("chainChanged", chainHex())
      }
      return null
    },
    wallet_addEthereumChain: async ([parameter]) => {
      const wanted = Number(BigInt((parameter as { readonly chainId: string }).chainId))
      if (options.chains.some((chain) => chain.chainId === wanted)) return null
      throw new ProviderError(4902, `Unrecognized chain ID ${toHex(wanted)}: the devnet has no such chain.`)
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
    eth_sendTransaction: async ([request]) =>
      (await serial(() => submit(request as TransactionParams))).transactionHash,
    ...calls
  }

  const run = async (method: string, params: ReadonlyArray<unknown>): Promise<Envelope> => {
    const started = performance.now()
    let envelope: Envelope
    try {
      if (needsAuthorization.has(method) && !connected) {
        throw new ProviderError(4100, "The requested account and/or method has not been authorized by the user.")
      }
      const handler = handlers[method]
      if (handler !== undefined) envelope = { result: await handler(params) }
      else if (method === "eth_sign" || method.startsWith("wallet_")) {
        throw new ProviderError(4200, `The devnet wallet does not support ${method}.`)
      } else envelope = { result: await rpc(method, params) }
    } catch (error) {
      envelope = error instanceof ProviderError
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
