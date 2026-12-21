/**
 * A Safe multisig on a devnet chain, as an app sees one through Safe{Wallet} over WalletConnect: an EIP-1193
 * provider whose sends are proposals answered with their `safeTxHash`, which the Safe's owners confirm and which run
 * through `execTransaction` once enough of them have signed.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Address,
  type Chain,
  type Client,
  concat,
  createWalletClient,
  custom,
  type CustomTransport,
  type EIP1193Provider,
  encodeFunctionData,
  encodePacked,
  type Hex,
  isAddressEqual,
  type JsonRpcAccount,
  type LocalAccount,
  parseAbi,
  type RpcTransactionReceipt,
  size,
  toEventSelector,
  toHex,
  type Transport,
  type WalletClient,
  zeroAddress
} from "viem"
import { readContract } from "viem/actions"

import { send } from "./actions/send.ts"
import { DevnetActionError } from "./errors.ts"
import { callReceipt, makeSerial, ProviderError, type TransactionParams } from "./internal/calls.ts"
import { request } from "./internal/request.ts"

/**
 * The Safe versions a Safe wallet runs on.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type SafeWalletVersion = "1.3.0" | "1.4.1"

// The canonical deployments the `safe` module installs.
const deployments = {
  "1.3.0": {
    singleton: "0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552",
    l2Singleton: "0x3E5c63644E683549055b9Be8653de26E0B4CD36E",
    proxyFactory: "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2",
    multiSendCallOnly: "0x40A2aCCbd92BCA938b02010E17A5b8929b49130D",
    fallbackHandler: "0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4"
  },
  "1.4.1": {
    singleton: "0x41675C099F32341bf84BFc5382aF534df5C7461a",
    l2Singleton: "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762",
    proxyFactory: "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67",
    multiSendCallOnly: "0x9641d764fc13c8B624c04430C7356C1C7C8102e2",
    fallbackHandler: "0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99"
  }
} as const satisfies Record<SafeWalletVersion, Record<string, Address>>

const safeAbi = parseAbi([
  "function setup(address[] owners, uint256 threshold, address to, bytes data, address fallbackHandler, address paymentToken, uint256 payment, address paymentReceiver)",
  "function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool)",
  "function getTransactionHash(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, uint256 nonce) view returns (bytes32)",
  "function nonce() view returns (uint256)",
  "function getThreshold() view returns (uint256)",
  "function getOwners() view returns (address[])",
  "function VERSION() view returns (string)",
  "function createProxyWithNonce(address singleton, bytes initializer, uint256 saltNonce) returns (address)",
  "function multiSend(bytes transactions) payable"
])

// The same in both versions, though 1.4.1 indexes `txHash`: one execution per transaction, so the selector suffices.
const executionSuccess = toEventSelector("ExecutionSuccess(bytes32,uint256)")
const executionFailure = toEventSelector("ExecutionFailure(bytes32,uint256)")

/**
 * The options of `createSafeWallet`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SafeWalletOptions {
  /**
   * The owners whose keys the wallet signs with. A new Safe has exactly these owners; an existing one (`address`)
   * must count each of them among its owners. The first proposes, and confirms each proposal as it makes it.
   */
  readonly owners: ReadonlyArray<LocalAccount>
  /** How many confirmations a new Safe needs: 1 by default. An existing Safe keeps its own. */
  readonly threshold?: number | undefined
  /** The Safe version a new Safe runs: `"1.4.1"` by default. An existing Safe keeps its own. */
  readonly version?: SafeWalletVersion | undefined
  /** Whether a new Safe uses the L2 singleton, which logs every execution in full. `false` by default. */
  readonly l2?: boolean | undefined
  /** The salt nonce of a new Safe's proxy; random by default. */
  readonly saltNonce?: bigint | undefined
  /** An existing Safe to act for, instead of deploying one. */
  readonly address?: Address | undefined
  /** Whether a proposal executes as soon as it has enough confirmations. `false` by default. */
  readonly autoExecute?: boolean | undefined
  /**
   * The `safeTxGas` of each proposal: 0 by default, so a failing call reverts the whole execution. With more, the
   * execution is mined and logs `ExecutionFailure` instead.
   */
  readonly safeTxGas?: bigint | undefined
  /** The account that pays for the deploy and the executions; the client's account by default. */
  readonly executor?: LocalAccount | undefined
  /** The chain id the wallet reports; the chain's own by default. */
  readonly chainId?: number | undefined
}

/**
 * A Safe transaction the wallet proposed: what it runs, at which Safe nonce, who confirmed it, and how it ended.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SafeProposal {
  /** The EIP-712 hash the owners sign, and the id the wallet answers with. */
  readonly safeTxHash: Hex
  readonly nonce: bigint
  readonly to: Address
  readonly value: bigint
  readonly data: Hex
  /** `0` calls `to`; `1` delegates to it, as a bundle does to MultiSendCallOnly. */
  readonly operation: 0 | 1
  readonly safeTxGas: bigint
  /** The owners who signed it, in the order they did. */
  readonly confirmations: ReadonlyArray<Address>
  /** `"failure"` when the execution was mined but its call failed (`ExecutionFailure`). */
  readonly status: "pending" | "success" | "failure"
  /** The `execTransaction` transaction, once executed. */
  readonly transactionHash: Hex | undefined
}

/**
 * A Safe wallet: the Safe, its EIP-1193 provider, a viem transport and wallet client over it, the proposals waiting
 * for execution, and the owners' side of the multisig (`propose`, `confirm`, `execute`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SafeWallet {
  /** The Safe's address: the account the wallet reports. */
  readonly address: Address
  readonly version: SafeWalletVersion
  readonly owners: ReadonlyArray<LocalAccount>
  readonly provider: EIP1193Provider
  /** `custom(provider)`: pass it to `createWalletClient`, wagmi's connectors or your app's own client. */
  readonly transport: CustomTransport
  /** A wallet client over `transport` whose account is the Safe's address. */
  readonly client: WalletClient<CustomTransport, Chain, JsonRpcAccount>
  /** The method of every request the wallet received, oldest first. */
  readonly requests: ReadonlyArray<string>
  /** The proposals not executed yet, oldest first. */
  readonly pending: ReadonlyArray<SafeProposal>
  /**
   * Proposes a Safe transaction at the next free nonce, confirmed by the first owner; with `autoExecute`, executes it
   * when that is enough.
   */
  readonly propose: (transaction: {
    readonly to: Address
    readonly value?: bigint | undefined
    readonly data?: Hex | undefined
    readonly operation?: 0 | 1 | undefined
  }) => Promise<SafeProposal>
  /** Adds `owner`'s signature to a proposal; with `autoExecute`, executes it once it has enough. */
  readonly confirm: (safeTxHash: Hex, owner: Address) => Promise<SafeProposal>
  /** Executes a proposal with its confirmations through `execTransaction`, sent by the executor. */
  readonly execute: (safeTxHash: Hex) => Promise<SafeProposal>
}

interface Proposal {
  readonly safeTxHash: Hex
  readonly nonce: bigint
  readonly to: Address
  readonly value: bigint
  readonly data: Hex
  readonly operation: 0 | 1
  readonly safeTxGas: bigint
  readonly signatures: Map<Address, Hex>
  status: SafeProposal["status"]
  transactionHash: Hex | undefined
}

const view = (proposal: Proposal): SafeProposal => ({
  safeTxHash: proposal.safeTxHash,
  nonce: proposal.nonce,
  to: proposal.to,
  value: proposal.value,
  data: proposal.data,
  operation: proposal.operation,
  safeTxGas: proposal.safeTxGas,
  confirmations: [...proposal.signatures.keys()],
  status: proposal.status,
  transactionHash: proposal.transactionHash
})

const invalid = (message: string, hint?: string) => new DevnetActionError({ kind: "InvalidParameters", message, hint })

// Safe's ECDSA signature over the hash itself (v 27 or 28), or eth_sign's over its prefixed form (v + 4).
const signHash = async (owner: LocalAccount, hash: Hex): Promise<Hex> => {
  if (owner.sign !== undefined) return owner.sign({ hash })
  const signature = await owner.signMessage({ message: { raw: hash } })
  return concat([`0x${signature.slice(2, 130)}`, toHex(Number(BigInt(`0x${signature.slice(130)}`)) + 4, { size: 1 })])
}

// MultiSendCallOnly's packed transactions: operation, to, value, data length, data.
const multiSendData = (calls: ReadonlyArray<TransactionParams>): Hex =>
  encodeFunctionData({
    abi: safeAbi,
    functionName: "multiSend",
    args: [concat(calls.map((call) => {
      const data = call.data ?? "0x"
      return encodePacked(["uint8", "address", "uint256", "uint256", "bytes"], [
        0,
        call.to ?? zeroAddress,
        BigInt(call.value ?? 0),
        BigInt(size(data)),
        data
      ])
    }))]
  })

const deploySafe = async (
  client: Client<Transport, Chain>,
  executor: LocalAccount,
  options: SafeWalletOptions,
  version: SafeWalletVersion
): Promise<Address> => {
  const deployment = deployments[version]
  const threshold = options.threshold ?? 1
  if (options.owners.length === 0 || threshold < 1 || threshold > options.owners.length) {
    throw invalid(`A Safe of ${options.owners.length} owners cannot have a threshold of ${threshold}.`)
  }
  const singleton = options.l2 === true ? deployment.l2Singleton : deployment.singleton
  const code = await request<Hex>(client, "eth_getCode", [singleton, "latest"])
  if (code === "0x") {
    throw invalid(
      `Safe ${version} is not deployed on chain ${client.chain.id}.`,
      `Add safe({ chains: [...], versions: ["${version}"] }) from devnet/modules/safe to the devnet.`
    )
  }
  const initializer = encodeFunctionData({
    abi: safeAbi,
    functionName: "setup",
    args: [
      options.owners.map((owner) => owner.address),
      BigInt(threshold),
      zeroAddress,
      "0x",
      deployment.fallbackHandler,
      zeroAddress,
      BigInt(0),
      zeroAddress
    ]
  })
  const saltNonce = options.saltNonce ?? BigInt(toHex(crypto.getRandomValues(new Uint8Array(16))))
  const data = encodeFunctionData({
    abi: safeAbi,
    functionName: "createProxyWithNonce",
    args: [singleton, initializer, saltNonce]
  })
  // The proxy's address is the call's result; the send then creates it there.
  const result = await request<Hex>(client, "eth_call", [{ from: executor.address, to: deployment.proxyFactory, data }])
  await send(client, { account: executor, to: deployment.proxyFactory, data })
  return `0x${result.slice(26)}` as Address
}

const attachSafe = async (
  client: Client<Transport, Chain>,
  address: Address,
  owners: ReadonlyArray<LocalAccount>
): Promise<SafeWalletVersion> => {
  const [version, onChain] = await Promise.all([
    readContract(client, { address, abi: safeAbi, functionName: "VERSION" }),
    readContract(client, { address, abi: safeAbi, functionName: "getOwners" })
  ])
  if (version !== "1.3.0" && version !== "1.4.1") throw invalid(`${address} runs Safe ${version}, not 1.3.0 or 1.4.1.`)
  const stranger = owners.find((owner) => !onChain.some((candidate) => isAddressEqual(candidate, owner.address)))
  if (stranger !== undefined) throw invalid(`${stranger.address} is not an owner of the Safe ${address}.`)
  return version
}

/**
 * Deploys a Safe (or attaches to `address`) and creates a wallet that acts for it as Safe{Wallet} does over
 * WalletConnect.
 *
 * **Details**
 *
 * A new Safe is a proxy of the canonical singleton (the L2 one with `l2`) from the proxy factory, with the
 * compatibility fallback handler, deployed by the executor (the client's account unless `executor` is given). The
 * provider answers `eth_sendTransaction` with a proposal's `safeTxHash`, never a transaction hash, and serves
 * EIP-5792: `wallet_sendCalls` proposes the calls as one Safe transaction (a delegate call to MultiSendCallOnly for
 * two or more) and answers with its `safeTxHash` as the bundle id; `wallet_getCallsStatus` reports 100 until it is
 * executed, then 200, or 500 when the execution logged `ExecutionFailure`. Proposals take the Safe's nonces in
 * order. Each is confirmed by the first owner when proposed; `confirm` adds other owners' signatures (Safe's ECDSA
 * format, sorted by owner when executed). With `autoExecute`, a proposal executes as soon as it has the Safe's
 * threshold; otherwise `execute` runs it. Other requests go to the node; `personal_sign`, typed data and other
 * `wallet_*` methods are refused with 4200.
 *
 * **Gotchas**
 *
 * The Safe contracts must be on the chain: `safe({ chains, versions: ["1.4.1"] })` from `devnet/modules/safe`. A
 * proposal executes only at the Safe's current nonce, so an earlier pending one blocks it. With `safeTxGas` 0 (the
 * default), a failing call reverts the execution: `execute` throws and the proposal stays pending. The proposals live
 * in the wallet, so reverting the chain to a snapshot does not forget them.
 *
 * **Example** (A 2-of-2 Safe that an app sends through)
 *
 * ```ts
 * import { createSafeWallet } from "devnet/viem"
 *
 * const safe = await createSafeWallet(client, { owners: [alice, bob], threshold: 2, autoExecute: true })
 * const { id } = await safe.client.sendCalls({ calls: [{ to: carol, value: 1n }, { to: dave, value: 2n }] })
 * // The app sees a pending bundle until the second owner signs.
 * await safe.confirm(id as `0x${string}`, bob.address)
 * const { status } = await safe.client.waitForCallsStatus({ id })
 * // status === "success"
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const createSafeWallet = async (
  client: Client<Transport, Chain>,
  options: SafeWalletOptions
): Promise<SafeWallet> => {
  const executor = options.executor ?? (client.account?.type === "local" ? client.account as LocalAccount : undefined)
  if (executor === undefined) {
    throw invalid("A Safe wallet needs an executor: pass `executor` or create the client with a local account.")
  }
  const [proposer] = options.owners
  if (proposer === undefined) throw invalid("A Safe wallet needs at least one owner.")
  const version = options.address === undefined ? options.version ?? "1.4.1" : undefined
  const address = options.address ?? await deploySafe(client, executor, options, version!)
  const safeVersion = version ?? await attachSafe(client, address, options.owners)
  const chainId = options.chainId ?? client.chain.id
  const safeTxGas = options.safeTxGas ?? BigInt(0)
  const proposals: Array<Proposal> = []
  const requests: Array<string> = []
  const serial = makeSerial()

  const read = <const name extends "nonce" | "getThreshold">(functionName: name) =>
    readContract(client, { address, abi: safeAbi, functionName })
  const find = (safeTxHash: unknown) => {
    const proposal = proposals.find((candidate) => candidate.safeTxHash === safeTxHash)
    if (proposal === undefined) throw invalid(`The Safe wallet has no proposal ${String(safeTxHash)}.`)
    return proposal
  }
  const owner = (address: Address) => {
    const account = options.owners.find((candidate) => isAddressEqual(candidate.address, address))
    if (account === undefined) throw invalid(`The Safe wallet holds no owner ${address}.`)
    return account
  }

  const run = async (proposal: Proposal) => {
    const [nonce, threshold] = await Promise.all([read("nonce"), read("getThreshold")])
    if (proposal.status !== "pending") throw invalid(`The proposal ${proposal.safeTxHash} was already executed.`)
    if (proposal.nonce !== nonce) {
      throw invalid(`The proposal ${proposal.safeTxHash} has nonce ${proposal.nonce}; the Safe is at nonce ${nonce}.`)
    }
    if (BigInt(proposal.signatures.size) < threshold) {
      throw invalid(
        `The proposal ${proposal.safeTxHash} has ${proposal.signatures.size} of the ${threshold} confirmations it needs.`
      )
    }
    // A Safe checks its owners' signatures in ascending address order.
    const signatures = [...proposal.signatures].sort(([a], [b]) => (BigInt(a) < BigInt(b) ? -1 : 1))
    const { hash, receipt } = await send(client, {
      account: executor,
      to: address,
      data: encodeFunctionData({
        abi: safeAbi,
        functionName: "execTransaction",
        args: [
          proposal.to,
          proposal.value,
          proposal.data,
          proposal.operation,
          proposal.safeTxGas,
          BigInt(0),
          BigInt(0),
          zeroAddress,
          zeroAddress,
          concat(signatures.map(([, signature]) => signature))
        ]
      })
    })
    const logged = receipt.logs.find((log) =>
      isAddressEqual(log.address, address) &&
      (log.topics[0] === executionSuccess || log.topics[0] === executionFailure)
    )
    proposal.status = logged?.topics[0] === executionFailure ? "failure" : "success"
    proposal.transactionHash = hash
  }

  const autoExecute = async (proposal: Proposal) => {
    if (options.autoExecute !== true) return
    if (BigInt(proposal.signatures.size) >= await read("getThreshold")) await run(proposal)
  }

  const propose: SafeWallet["propose"] = (transaction) =>
    serial(async () => {
      const onChain = await read("nonce")
      const next = proposals.filter((candidate) => candidate.status === "pending").reduce(
        (nonce, candidate) => (candidate.nonce >= nonce ? candidate.nonce + BigInt(1) : nonce),
        onChain
      )
      const fields = {
        to: transaction.to,
        value: transaction.value ?? BigInt(0),
        data: transaction.data ?? "0x",
        operation: transaction.operation ?? 0,
        safeTxGas
      } as const
      const safeTxHash = await readContract(client, {
        address,
        abi: safeAbi,
        functionName: "getTransactionHash",
        args: [
          fields.to,
          fields.value,
          fields.data,
          fields.operation,
          fields.safeTxGas,
          BigInt(0),
          BigInt(0),
          zeroAddress,
          zeroAddress,
          next
        ]
      })
      const proposal: Proposal = {
        ...fields,
        safeTxHash,
        nonce: next,
        signatures: new Map([[proposer.address, await signHash(proposer, safeTxHash)]]),
        status: "pending",
        transactionHash: undefined
      }
      proposals.push(proposal)
      await autoExecute(proposal)
      return view(proposal)
    })

  const confirm: SafeWallet["confirm"] = (safeTxHash, address) =>
    serial(async () => {
      const proposal = find(safeTxHash)
      const account = owner(address)
      if (!proposal.signatures.has(account.address)) {
        proposal.signatures.set(account.address, await signHash(account, proposal.safeTxHash))
      }
      if (proposal.status === "pending") await autoExecute(proposal)
      return view(proposal)
    })

  const execute: SafeWallet["execute"] = (safeTxHash) =>
    serial(async () => {
      const proposal = find(safeTxHash)
      await run(proposal)
      return view(proposal)
    })

  const checkFrom = (from: unknown) => {
    if (typeof from === "string" && !isAddressEqual(from as Address, address)) {
      throw new ProviderError(4100, `The wallet has no account ${from}.`)
    }
  }
  // What the app sees when a proposal or its execution fails: a provider error, as from a real wallet.
  const answer = async <A>(f: () => Promise<A>): Promise<A> => {
    try {
      return await f()
    } catch (error) {
      if (error instanceof ProviderError) throw error
      throw new ProviderError(-32603, (error as { readonly shortMessage?: string }).shortMessage ?? String(error))
    }
  }

  const handlers: Record<string, (params: ReadonlyArray<any>) => Promise<unknown>> = {
    eth_accounts: async () => [address],
    eth_requestAccounts: async () => [address],
    eth_chainId: async () => toHex(chainId),
    wallet_switchEthereumChain: async ([parameter]) => {
      if (Number(BigInt((parameter as { readonly chainId: Hex }).chainId)) === chainId) return null
      throw new ProviderError(4902, `The wallet stays on chain ${toHex(chainId)}.`)
    },
    eth_sendTransaction: async ([transaction]) => {
      const params = transaction as TransactionParams
      checkFrom(params.from)
      if (params.to === undefined || params.to === null) {
        throw new ProviderError(-32602, "A Safe wallet cannot deploy a contract with eth_sendTransaction.")
      }
      const to = params.to
      const proposal = await answer(() => propose({ to, value: BigInt(params.value ?? 0), data: params.data }))
      return proposal.safeTxHash
    },
    wallet_getCapabilities: async ([, chainIds]) => {
      const wanted = (chainIds as ReadonlyArray<Hex> | undefined)?.map((id) => Number(BigInt(id)))
      if (wanted !== undefined && !wanted.includes(chainId)) return {}
      return { [toHex(chainId)]: { atomic: { status: "supported" } } }
    },
    wallet_sendCalls: async ([parameters]) => {
      const request = parameters as {
        readonly chainId?: Hex | undefined
        readonly from?: Address | undefined
        readonly calls: ReadonlyArray<TransactionParams & { readonly capabilities?: Record<string, unknown> }>
        readonly capabilities?: Readonly<Record<string, { readonly optional?: boolean | undefined }>> | undefined
      }
      if (request.chainId !== undefined && Number(BigInt(request.chainId)) !== chainId) {
        throw new ProviderError(5710, `The wallet is on chain ${toHex(chainId)}, not ${request.chainId}.`)
      }
      checkFrom(request.from)
      for (const [name, capability] of Object.entries(request.capabilities ?? {})) {
        if (capability?.optional !== true) {
          throw new ProviderError(5700, `The wallet does not support the capability ${name}.`)
        }
      }
      const [single] = request.calls
      if (single === undefined) throw new ProviderError(-32602, "wallet_sendCalls needs at least one call.")
      const transaction = request.calls.length === 1
        ? { to: single.to ?? zeroAddress, value: BigInt(single.value ?? 0), data: single.data }
        : { to: deployments[safeVersion].multiSendCallOnly, data: multiSendData(request.calls), operation: 1 as const }
      const proposal = await answer(() => propose(transaction))
      return { id: proposal.safeTxHash }
    },
    wallet_getCallsStatus: async ([id]) => {
      const proposal = proposals.find((candidate) => candidate.safeTxHash === id)
      if (proposal === undefined) throw new ProviderError(5730, `Unknown bundle id ${String(id)}.`)
      const receipt = proposal.transactionHash === undefined
        ? undefined
        : await request<RpcTransactionReceipt>(client, "eth_getTransactionReceipt", [proposal.transactionHash])
      return {
        version: "2.0.0",
        id,
        chainId: toHex(chainId),
        atomic: true,
        status: proposal.status === "pending" ? 100 : proposal.status === "success" ? 200 : 500,
        receipts: receipt === undefined ? [] : [callReceipt(receipt)]
      }
    },
    wallet_showCallsStatus: async ([id]) => {
      if (!proposals.some((candidate) => candidate.safeTxHash === id)) {
        throw new ProviderError(5730, `Unknown bundle id ${String(id)}.`)
      }
      return null
    }
  }

  const provider: EIP1193Provider = {
    request: (async ({ method, params }: { readonly method: string; readonly params?: unknown }) => {
      requests.push(method)
      const handler = handlers[method]
      if (handler !== undefined) return handler((params ?? []) as ReadonlyArray<unknown>)
      if (
        method.startsWith("wallet_") || method === "eth_sign" || method === "personal_sign" ||
        method.startsWith("eth_signTypedData")
      ) {
        throw new ProviderError(4200, `The Safe wallet does not support ${method}.`)
      }
      return client.request({ method, params } as never)
    }) as EIP1193Provider["request"],
    // The wallet never changes account or chain, so it has no events to emit.
    on: () => undefined,
    removeListener: () => undefined
  }
  const transport = custom(provider, { retryCount: 0 })

  return {
    address,
    version: safeVersion,
    owners: options.owners,
    provider,
    transport,
    client: createWalletClient({
      account: address,
      chain: client.chain,
      transport,
      pollingInterval: client.pollingInterval
    }),
    get requests() {
      return [...requests]
    },
    get pending() {
      return proposals.filter((proposal) => proposal.status === "pending").map(view)
    },
    propose,
    confirm,
    execute
  }
}
