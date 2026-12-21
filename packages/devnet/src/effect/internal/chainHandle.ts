/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as Inspectable from "effect/Inspectable"
import * as Path from "effect/Path"
import * as Redacted from "effect/Redacted"
import * as Ref from "effect/Ref"
import * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { type Address, type Chain, type Hex, keccak256, type LocalAccount, toHex } from "viem"

import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts"
import { withChainTime } from "../../viem/internal/tempoChain.ts"

import { label as viemLabel } from "../../viem/actions/deploy.ts"
import { simulateAt, type SimulateAtOptions } from "../../viem/actions/simulateAt.ts"
import { localChain, mirrorChain } from "../../viem/chain.ts"
import { createDevnetClient, type DevnetClient } from "../../viem/client.ts"
import { createSafeWallet, type SafeWalletOptions } from "../../viem/safeWallet.ts"
import { devnetTransport, makeTransportHandle, type TransportHandle } from "../../viem/transport.ts"
import { createDevnetWallet, type DevnetWalletOptions } from "../../viem/wallet.ts"
import * as Anvil from "../Anvil.ts"
import * as Backend from "../Backend.ts"
import * as Binary from "../Binary.ts"
import { type Handle, handleTypeId, type Status } from "../Chain.ts"
import type * as DevnetError from "../DevnetError.ts"
import * as Source from "../Source.ts"
import type { ChainConfig } from "./chainConfig.ts"
import { use } from "./chainUse.ts"
import * as Verbs from "./chainVerbs.ts"
import type { DevnetOptions } from "./declaration.ts"
import { type ChainNode, startEngine } from "./docker/engineChain.ts"
import { RpcTracing, tracingHook } from "./rpcTracing.ts"

/**
 * What a chain node needs to start one chain of a devnet.
 */
interface ChainPlan {
  readonly devnet: string
  readonly name: string
  readonly declaration: ChainConfig
  /** The resolved chain id; `undefined` for a fork that keeps the upstream id. */
  readonly chainId: number | undefined
  readonly parentChainId: number | undefined
  /** Another chain of the devnet settles on this one, so its client gets the L1 actions. */
  readonly isParent: boolean
  /** A directory of its own; each start (and restart) uses a fresh subdirectory. */
  readonly directory: string
  readonly options: DevnetOptions
  /** Called after a crash and after a restart, so snapshots taken before are known to be stale. */
  readonly onInvalidate: (cause: "crash" | "restart") => Effect.Effect<void>
}

/**
 * A started chain: its handle, and what the manifest records about the node.
 *
 * @internal
 */
export interface RunningChain {
  readonly handle: Handle
  /** `anvil_metadata.instanceId` of the current node; it changes on restart. */
  readonly instanceId: Effect.Effect<Hex>
  readonly anvil: { readonly version: string; readonly commit: string | undefined }
  /** The current node process. */
  readonly node: Effect.Effect<Backend.NodeHandle>
  /** The dev accounts' keys, in the order of `handle.accounts`, for the manifest. */
  readonly privateKeys: ReadonlyArray<Hex>
}

/** The services a chain needs to (re)start its node. */
type StartServices = Backend.Backend | Binary.Binary | FileSystem.FileSystem | Path.Path | HttpClient.HttpClient

interface Generation {
  readonly scope: Scope.Closeable
  readonly instance: ChainNode
}

const fromAnvil = (instance: Anvil.Instance): ChainNode => ({
  chainId: instance.chainId,
  rpcUrl: instance.rpcUrl,
  wsUrl: instance.wsUrl,
  port: instance.port,
  hardfork: instance.hardfork.flag,
  privateKeys: instance.accounts.map((account) => Redacted.value(account.privateKey)),
  node: instance.node,
  version: { text: instance.capabilities.binary.versionText, commit: instance.capabilities.binary.commit },
  instanceId: undefined
})

const HandleProto = {
  ...Inspectable.BaseProto,
  [handleTypeId]: handleTypeId,
  toJSON(this: Handle) {
    return {
      _id: "Chain.Handle",
      devnet: this.devnet,
      name: this.name,
      chainId: this.chainId,
      hardfork: this.hardfork,
      rpcUrl: this.rpcUrl
    }
  }
}

const crashedStatus = (error: DevnetError.DevnetError): Status => {
  const reason = error.reason
  return reason._tag === "ProcessCrashed"
    ? { _tag: "Crashed", exitCode: reason.exitCode, signal: reason.signal, tail: reason.outputTail.slice(-50) }
    : { _tag: "Crashed", exitCode: undefined, signal: undefined, tail: [error.message] }
}

/**
 * The viem side of a chain: its transport (with request spans when `RpcTracing` is on), client, accounts and chain.
 */
interface ViemSide {
  readonly transport: TransportHandle
  readonly client: DevnetClient
  readonly accounts: ReadonlyArray<PrivateKeyAccount>
  readonly chain: Chain
}

/** @internal */
export const makeViemSide = Effect.fnUntraced(function*(params: {
  readonly devnet: string
  readonly name: string
  readonly declaration: ChainConfig
  readonly rpcUrl: string
  readonly wsUrl: string
  readonly chainId: number
  readonly parentChainId: number | undefined
  readonly isParent: boolean
  readonly privateKeys: ReadonlyArray<Hex>
  /** The `--hardfork` flag the node runs, such as `"tempo:T14"`. */
  readonly hardfork: string
  /** The node software when it is not anvil. */
  readonly engine?: string | undefined
}) {
  const { declaration, name } = params
  const tracing = yield* RpcTracing
  const services = yield* Effect.context<never>()
  const transport = makeTransportHandle({
    rpcUrl: params.rpcUrl,
    wsUrl: params.wsUrl,
    chain: name,
    chainId: params.chainId,
    family: declaration.family,
    engine: params.engine,
    devnet: params.devnet,
    onRequest: tracing ? tracingHook(services, name) : undefined
  })
  const accounts = params.privateKeys.map((key) => privateKeyToAccount(key))
  const l1 = declaration.l1Contracts
  const parentId = params.parentChainId
  const contracts = {
    ...declaration.viemContracts,
    ...(l1 === undefined || parentId === undefined ? {} : {
      portal: { [parentId]: { address: l1.portal } },
      l1StandardBridge: { [parentId]: { address: l1.l1StandardBridge } },
      disputeGameFactory: { [parentId]: { address: l1.disputeGameFactory } }
    })
  }
  const urls = {
    rpcUrl: params.rpcUrl,
    wsUrl: params.wsUrl,
    id: params.chainId,
    sourceId: params.parentChainId,
    contracts
  }
  const base = Source.isFork(declaration.source)
    ? mirrorChain(declaration.viemChain, { ...urls, forkBlock: declaration.source.blockNumber })
    : localChain(declaration.viemChain, urls)
  // viem gates Tempo transaction features on the chain's hardfork, lowercased: "tempo:T14" is "t14".
  const chain: typeof base = declaration.family === "tempo"
    ? withChainTime({ ...base, hardfork: params.hardfork.split(":").at(-1)!.toLowerCase() } as typeof base)
    : base
  const client = createDevnetClient({
    chain,
    transport: devnetTransport(transport, { traceOnFailure: true }),
    family: declaration.family,
    l1: params.isParent,
    account: accounts[0]
  })
  return { transport, client: client as DevnetClient, accounts, chain } satisfies ViemSide
})

/**
 * A chain handle over a viem side: the details, the lifecycle members, and `use` and the verbs bound to the client.
 *
 * @internal
 */
export const makeHandle = (side: ViemSide, members: {
  readonly devnet: string
  readonly name: string
  readonly family: ChainConfig["family"]
  readonly hardfork: string
  readonly parent: string | undefined
  readonly rpcUrl: string
  readonly wsUrl: string
  readonly logs: Handle["logs"]
  readonly status: Handle["status"]
  readonly statusChanges: Handle["statusChanges"]
  readonly restart: Handle["restart"]
  /** The seconds between blocks the chain declares, which `mine` sets back after its own interval. */
  readonly timestampInterval: number | "wall-clock"
}): Handle => {
  const { client } = side
  const { timestampInterval, ...fields } = members
  return Object.assign(Object.create(HandleProto), {
    ...fields,
    chainId: side.chain.id,
    chain: side.chain,
    client,
    transport: side.transport,
    accounts: side.accounts,
    use: <A>(f: (scoped: DevnetClient, signal: AbortSignal) => PromiseLike<A>) =>
      use(client, (scoped, signal) => Promise.resolve(f(scoped, signal))),
    mine: (params?: Parameters<typeof Verbs.mine>[1]) => Verbs.mine(client, params, timestampInterval),
    setBalance: (params: Parameters<typeof Verbs.setBalance>[1]) => Verbs.setBalance(client, params),
    impersonate: (params: Parameters<typeof Verbs.impersonate>[1]) => Verbs.impersonate(client, params),
    dealErc20: (params: Parameters<typeof Verbs.dealErc20>[1]) => Verbs.dealErc20(client, params),
    fund: (params: Parameters<typeof Verbs.fund>[1]) => Verbs.fund(client, params),
    setAllowance: (params: Parameters<typeof Verbs.setAllowance>[1]) => Verbs.setAllowance(client, params),
    send: (request: Parameters<typeof Verbs.send>[1]) => Verbs.send(client, request),
    simulateAt: (options: SimulateAtOptions) => use(client, (scoped) => simulateAt(scoped, options), "simulateAt"),
    deploy: (parameters: Parameters<typeof Verbs.deploy>[1]) => Verbs.deploy(client, parameters),
    label: (parameters: Parameters<typeof viemLabel>[1]) => Effect.sync(() => viemLabel(client, parameters)),
    wallet: (account: LocalAccount, options?: DevnetWalletOptions) => {
      const wallet = createDevnetWallet(client, { ...options, account })
      return Object.assign(wallet, {
        use: <A>(f: (scoped: typeof wallet.client, signal: AbortSignal) => PromiseLike<A>) =>
          use(wallet.client, (scoped, signal) => Promise.resolve(f(scoped, signal)), "wallet")
      })
    },
    // The wallet keeps the chain's own client: one scoped to this call's signal would stop working after it.
    safeWallet: (options: SafeWalletOptions) =>
      Effect.map(use(client, () => createSafeWallet(client, options), "safeWallet"), (wallet) => {
        const { confirm, execute, propose } = wallet
        return Object.assign(wallet, {
          propose: (transaction: Parameters<typeof propose>[0]) =>
            use(client, () => propose(transaction), "safeWallet.propose"),
          confirm: (safeTxHash: Hex, owner: Address) =>
            use(client, () => confirm(safeTxHash, owner), "safeWallet.confirm"),
          execute: (safeTxHash: Hex) => use(client, () => execute(safeTxHash), "safeWallet.execute"),
          use: <A>(f: (scoped: typeof wallet.client, signal: AbortSignal) => PromiseLike<A>) =>
            use(wallet.client, (scoped, signal) => Promise.resolve(f(scoped, signal)), "safeWallet")
        })
      })
  })
}

/**
 * Starts one chain in the current scope and builds its handle.
 *
 * **Details**
 *
 * Each node lives in its own child scope, so `restart` can stop it and start the next on the same port while the
 * transport, the client and the URLs stay. A watcher in that child scope turns an unexpected exit into a `Crashed`
 * status; a restart closes the scope, and with it the watcher, before stopping the node, so a requested stop is
 * never reported as a crash. When the outer scope closes, the transport refuses further requests first, then the
 * node stops.
 *
 * @internal
 */
export const startChain = Effect.fnUntraced(function*(plan: ChainPlan) {
  const scope = yield* Effect.scope
  // Restart runs later, from a fiber without these services, so they are captured one by one (a captured
  // context would also carry this scope).
  const backend = yield* Backend.Backend
  const binary = yield* Binary.Binary
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const http = yield* HttpClient.HttpClient
  const provideStart = <A, E>(effect: Effect.Effect<A, E, StartServices | Scope.Scope>, child: Scope.Scope) =>
    effect.pipe(
      Effect.provideService(Scope.Scope, child),
      Effect.provideService(Backend.Backend, backend),
      Effect.provideService(Binary.Binary, binary),
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HttpClient.HttpClient, http)
    )

  const { declaration, name } = plan
  const anvilOptions = {
    ...declaration.anvil,
    accounts: declaration.anvil.accounts ?? plan.options.accounts,
    // Two Tempo chains never share a consensus identity unless they pin the same seed.
    ...(declaration.family === "tempo"
      ? { tempo: { consensusSeed: keccak256(toHex(`devnet:tempo:${name}`)), ...declaration.anvil.tempo } }
      : {})
  }
  let generation = 0
  const launch = Effect.fnUntraced(function*(port: number | undefined) {
    generation++
    const child = yield* Scope.fork(scope)
    const config: Anvil.Config = {
      chain: name,
      family: declaration.definition,
      hardfork: declaration.hardfork,
      chainId: plan.chainId,
      source: declaration.source,
      options: port === undefined ? anvilOptions : { ...anvilOptions, server: { ...anvilOptions.server, port } },
      timestampInterval: declaration.timestampInterval,
      directory: path.join(plan.directory, `run-${generation}`),
      caveats: declaration.caveats,
      backend: declaration.backend
    }
    const ref = declaration.backend
    const started = ref !== undefined && ref.engine !== "anvil"
      ? startEngine({ chain: name, chainId: plan.chainId, port, ref })
      : Effect.map(Anvil.start(config, { binary: plan.options.anvil?.binary }), fromAnvil)
    const instance = yield* provideStart(started, child).pipe(Effect.onError(() => Scope.close(child, Exit.void)))
    return { scope: child, instance } satisfies Generation
  })

  const first = yield* launch(undefined)
  const current = yield* Ref.make<Generation>(first)
  const status = yield* SubscriptionRef.make<Status>({ _tag: "Starting" })

  const watch = (next: Generation) =>
    Effect.forkIn(
      next.instance.node.crashed.pipe(
        Effect.catch((error) =>
          SubscriptionRef.set(status, crashedStatus(error)).pipe(
            Effect.andThen(Effect.logError(`chain ${name} crashed`, error.message)),
            Effect.andThen(plan.onInvalidate("crash"))
          )
        )
      ),
      next.scope
    )
  yield* watch(first)

  const { instance } = first
  const side = yield* makeViemSide({
    devnet: plan.devnet,
    name,
    declaration,
    rpcUrl: instance.rpcUrl,
    wsUrl: instance.wsUrl,
    chainId: instance.chainId,
    parentChainId: plan.parentChainId,
    isParent: plan.isParent,
    privateKeys: instance.privateKeys,
    hardfork: instance.hardfork,
    engine: declaration.backend?.engine === "anvil" ? undefined : declaration.backend?.engine
  })
  const { client, transport } = side
  // Registered after the first node, so it runs before that node's scope closes: requests are refused first.
  yield* Effect.addFinalizer(() =>
    SubscriptionRef.set(status, { _tag: "Stopped" }).pipe(Effect.andThen(Effect.sync(() => transport.close())))
  )

  const readInstanceId = (generation: Generation) =>
    generation.instance.instanceId === undefined
      ? use(client, (c) => c.devnet.metadata(), "metadata").pipe(Effect.map((metadata) => metadata.instanceId))
      : Effect.succeed(generation.instance.instanceId)
  const instanceId = yield* Ref.make<Hex>(yield* readInstanceId(first))
  yield* SubscriptionRef.set(status, { _tag: "Running" })

  const lock = yield* Semaphore.make(1)
  const restart = lock.withPermits(1)(
    Effect.gen(function*() {
      const previous = yield* Ref.get(current)
      yield* SubscriptionRef.set(status, { _tag: "Restarting" })
      yield* Scope.close(previous.scope, Exit.void)
      const next = yield* launch(previous.instance.port)
      yield* Ref.set(current, next)
      yield* watch(next)
      yield* Ref.set(instanceId, yield* readInstanceId(next))
      yield* SubscriptionRef.set(status, { _tag: "Running" })
      yield* plan.onInvalidate("restart")
    }).pipe(
      Effect.tapError((error) => SubscriptionRef.set(status, crashedStatus(error))),
      Effect.withSpan("Chain.restart", { attributes: { "devnet.chain": name } })
    )
  )

  const handle = makeHandle(side, {
    devnet: plan.devnet,
    name,
    family: declaration.family,
    hardfork: instance.hardfork,
    parent: declaration.parent,
    rpcUrl: instance.rpcUrl,
    wsUrl: instance.wsUrl,
    logs: Stream.unwrap(Effect.map(Ref.get(current), (live) => live.instance.node.logs.lines)),
    status: SubscriptionRef.get(status),
    statusChanges: SubscriptionRef.changes(status),
    restart,
    timestampInterval: declaration.timestampInterval
  })
  return {
    handle,
    instanceId: Ref.get(instanceId),
    node: Effect.map(Ref.get(current), (live) => live.instance.node),
    privateKeys: instance.privateKeys,
    anvil: { version: instance.version.text, commit: instance.version.commit }
  } satisfies RunningChain
})
