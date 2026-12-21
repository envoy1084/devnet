/**
 * Building the Promise handles over the Effect ones.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type { Address, Hex } from "viem"

import type * as Chain from "../effect/Chain.ts"
import type * as Devnet from "../effect/Devnet.ts"
import { derive, type DeriveOptions } from "../effect/internal/accounts.ts"
import type { DevnetClock, Span } from "../effect/internal/chainClock.ts"
import { promiseSurface } from "../effect/internal/setupPipeline.ts"
import type { SnapshotValue } from "../effect/internal/snapshotStore.ts"
import { modulesOf } from "../effect/internal/startup.ts"
import type { DevnetHandle } from "../effect/internal/surface.ts"
import { clientDefaults } from "../viem/client.ts"
import { toAsyncDisposable } from "./internal/disposable.ts"
import { iterate } from "./internal/iterate.ts"
import { type FacadeState, run, stop } from "./internal/runtime.ts"
import { tempoHandle } from "./tempo.ts"
import type { CallOptions, ChainHandle, Isolation } from "./types.ts"

const DevnetHandleTypeId = "~devnet/promise/DevnetHandle"
const ChainHandleTypeId = "~devnet/promise/ChainHandle"

interface Internals {
  readonly state: FacadeState
  readonly handle: Devnet.HandleMembers<Devnet.Devnet.Any> & { readonly chains: Readonly<Record<string, Chain.Handle>> }
}

// The devnet handle's methods live on its prototype, so its own keys are its data and its chains only.
const internals = new WeakMap<object, Internals>()
const of = (self: object): Internals => internals.get(self)!

const DevnetProto = {
  [DevnetHandleTypeId]: DevnetHandleTypeId,
  logs(this: object, options?: CallOptions & { readonly chain?: string | undefined }) {
    const { handle, state } = of(this)
    return iterate(state, options?.chain === undefined ? handle.logs : handle.chains[options.chain]!.logs, options)
  },
  manifest(this: object, options?: CallOptions) {
    const { handle, state } = of(this)
    return run(state, "manifest", handle.manifest, options)
  },
  status(this: object, options?: CallOptions) {
    const { handle, state } = of(this)
    return run(state, "status", handle.status, options)
  },
  restart(this: object, options?: CallOptions & { readonly chain?: string | undefined }) {
    const { handle, state } = of(this)
    return run(state, "restart", handle.restart({ chain: options?.chain }), options)
  },
  snapshot(this: object, options?: CallOptions) {
    const { handle, state } = of(this)
    return run(state, "snapshot", handle.snapshot, options)
  },
  revert(this: object, snapshot: SnapshotValue, options?: CallOptions) {
    const { handle, state } = of(this)
    return run(state, "revert", handle.revert(snapshot), options)
  },
  reset(this: object, options?: CallOptions) {
    const { handle, state } = of(this)
    return run(state, "reset", handle.reset, options)
  },
  isolate(this: object, options?: CallOptions): Promise<Isolation> {
    const { handle, state } = of(this)
    return toAsyncDisposable(
      state,
      "isolate",
      Effect.map(
        Effect.acquireRelease(handle.snapshot, (snapshot) => Effect.orDie(handle.revert(snapshot))),
        (snapshot) => ({
          snapshot,
          revert: (revertOptions?: CallOptions) => run(state, "isolate.revert", handle.revert(snapshot), revertOptions)
        })
      ),
      options
    )
  },
  get clock() {
    const { handle, state } = of(this)
    const { clock } = handle
    return {
      now: (
        options?: CallOptions & { readonly chain?: string | undefined; readonly at?: "latest" | "pending" | undefined }
      ) => run(state, "clock.now", clock.now(options), options),
      advance: (by: Span, options?: MoveOptions) => run(state, "clock.advance", clock.advance(by, options), options),
      warp: (to: bigint | Date, options?: MoveOptions) =>
        run(state, "clock.warp", clock.warp(seconds(to), options), options),
      sync: (options?: CallOptions) => run(state, "clock.sync", clock.sync, options)
    }
  },
  stop(this: object) {
    return stop(of(this).state)
  },
  [Symbol.asyncDispose](this: object) {
    return stop(of(this).state)
  },
  toJSON(this: { readonly id: string; readonly chains: Readonly<Record<string, unknown>> }) {
    return { _id: "DevnetHandle", id: this.id, chains: Object.keys(this.chains) }
  }
}

type MoveOptions = CallOptions & { readonly mine?: boolean | undefined; readonly chain?: string | undefined }

const seconds = (to: bigint | Date) => (typeof to === "bigint" ? to : BigInt(Math.floor(to.getTime() / 1000)))

const chainHandle = (
  state: FacadeState,
  chain: Chain.Handle,
  clock: DevnetClock,
  fields: Readonly<Record<string, unknown>>,
  contracts: Readonly<Record<string, unknown>>
) => {
  const method = (name: string) => `${chain.name}.${name}`
  const moves = { chain: chain.name }
  const facade: ChainHandle & Record<PropertyKey, unknown> = {
    [ChainHandleTypeId]: ChainHandleTypeId,
    name: chain.name,
    devnet: chain.devnet,
    chainId: chain.chainId,
    family: chain.family,
    hardfork: chain.hardfork,
    parent: chain.parent,
    chain: chain.chain,
    client: chain.client,
    transport: chain.transport,
    rpcUrl: chain.rpcUrl,
    wsUrl: chain.wsUrl,
    accounts: chain.accounts,
    contracts,
    clock: {
      now: (options?: CallOptions & { readonly at?: "latest" | "pending" | undefined }) =>
        run(state, method("clock.now"), clock.now({ ...moves, at: options?.at }), options),
      advance: (by: Span, options?: MoveOptions) =>
        run(state, method("clock.advance"), clock.advance(by, { ...moves, mine: options?.mine }), options),
      warp: (to: bigint | Date, options?: MoveOptions) =>
        run(state, method("clock.warp"), clock.warp(seconds(to), { ...moves, mine: options?.mine }), options)
    },
    logs: (options) => iterate(state, chain.logs, options),
    status: (options) => run(state, method("status"), chain.status, options),
    restart: (options) => run(state, method("restart"), chain.restart, options),
    use: (f, options) => run(state, method("use"), chain.use(f), options),
    mine: (params, options) => run(state, method("mine"), chain.mine(params), options),
    setBalance: (params, options) => run(state, method("setBalance"), chain.setBalance(params), options),
    impersonate: (params, options) =>
      toAsyncDisposable(state, method("impersonate"), chain.impersonate(params), options),
    dealErc20: (params, options) => run(state, method("dealErc20"), chain.dealErc20(params), options),
    fund: (params, options) => run(state, method("fund"), chain.fund(params), options),
    setAllowance: (params, options) => run(state, method("setAllowance"), chain.setAllowance(params), options),
    send: (request, options) => run(state, method("send"), chain.send(request), options),
    simulateAt: (options, callOptions) => run(state, method("simulateAt"), chain.simulateAt(options), callOptions),
    deploy: (parameters, options) => run(state, method("deploy"), chain.deploy(parameters), options),
    label: (parameters, options) => run(state, method("label"), chain.label(parameters), options),
    snapshot: (options) => run(state, method("snapshot"), chain.snapshot, options),
    revert: (snapshot, options) => run(state, method("revert"), chain.revert(snapshot), options),
    wallet: (account, walletOptions) => {
      const wallet = chain.wallet(account, walletOptions)
      // The Effect wallet is fresh, so its `use` is replaced in place, keeping its live `requests` array.
      const { use } = wallet
      return Object.assign(wallet, {
        use: <A>(f: Parameters<typeof use<A>>[0], options?: CallOptions) =>
          run(state, method("wallet.use"), use(f), options)
      })
    },
    safeWallet: (walletOptions, options) =>
      run(state, method("safeWallet"), chain.safeWallet(walletOptions), options).then((wallet) => {
        // The Effect wallet is fresh, so its members are replaced in place, keeping the `pending` getter.
        const { confirm, execute, propose, use } = wallet
        return Object.assign(wallet, {
          propose: (transaction: Parameters<typeof propose>[0], callOptions?: CallOptions) =>
            run(state, method("safeWallet.propose"), propose(transaction), callOptions),
          confirm: (safeTxHash: Hex, owner: Address, callOptions?: CallOptions) =>
            run(state, method("safeWallet.confirm"), confirm(safeTxHash, owner), callOptions),
          execute: (safeTxHash: Hex, callOptions?: CallOptions) =>
            run(state, method("safeWallet.execute"), execute(safeTxHash), callOptions),
          use: <A>(f: Parameters<typeof use<A>>[0], callOptions?: CallOptions) =>
            run(state, method("safeWallet.use"), use(f), callOptions)
        })
      })
  }
  if (chain.family === "tempo") facade.tempo = tempoHandle(state, chain)
  for (const [key, value] of Object.entries(fields)) {
    if (key in facade) throw new Error(`devnet: a module adds "${key}" to chain "${chain.name}", which already has it`)
    facade[key] = value
  }
  return facade
}

/**
 * Binds `signal` to every later call of a Promise devnet handle (and its chains and modules), until another signal or
 * `undefined` is bound: a test runner binds the running test's signal, so its calls end when the test is aborted.
 *
 * @internal
 */
export const bindSignal = (handle: object, signal: AbortSignal | undefined): void => {
  of(handle).state.bound = signal
}

/**
 * Builds the Promise handle of a started devnet: one chain handle per chain, with its modules' Promise fields,
 * at the top level and in `chains`.
 *
 * @internal
 */
export const makeDevnetHandle = <D extends Devnet.Devnet.Any>(
  state: FacadeState,
  handle: Devnet.Handle<D>
): DevnetHandle<D> => {
  const members = handle as unknown as Internals["handle"]
  const { contracts, instances, modules, setup } = modulesOf(handle)
  const chains: Record<string, ChainHandle> = {}
  for (const [name, chain] of Object.entries(members.chains)) {
    const runner = (module: string) => <A, E>(effect: Parameters<typeof run<A, E>>[2], options?: CallOptions) =>
      run(state, `${name}.${module}`, effect, options)
    const fields: Record<string, unknown> = {}
    // A setup module's outputs, with the Promise fields of its `start` half; a process module's fields directly.
    for (const loaded of setup.get(name)?.values() ?? []) {
      fields[loaded.name] = {
        ...promiseSurface(loaded, runner(loaded.name) as never),
        ...instances.get(loaded.name)?.promise?.(name, runner(loaded.name) as never)
      }
    }
    for (const module of modules) {
      if (!module.chains.includes(name) || module._tag === "SetupModule") continue
      Object.assign(fields, instances.get(module.name)?.promise?.(name, runner(module.name) as never) ?? {})
    }
    chains[name] = chainHandle(state, chain, members.clock, fields, contracts.get(name) ?? {})
  }
  // `derive` is not enumerable, so the array still reads as the dev accounts.
  const accounts = Object.defineProperty([...members.accounts], "derive", {
    value: (label: string, options?: DeriveOptions & CallOptions) =>
      run(state, "accounts.derive", derive(members as never, label, options), options)
  })
  const facade = Object.assign(Object.create(DevnetProto), {
    id: members.identifier,
    chains,
    accounts,
    clientDefaults,
    ...chains
  })
  for (const [name, instance] of instances) {
    const fields = instance.promiseDevnet?.(
      <A, E>(effect: Parameters<typeof run<A, E>>[2], options?: CallOptions) => run(state, name, effect, options)
    ) ?? {}
    for (const [key, value] of Object.entries(fields)) {
      if (key in facade) throw new Error(`devnet: a module adds "${key}" to the devnet, which already has it`)
      facade[key] = value
    }
  }
  internals.set(facade, { state, handle: members })
  return facade
}
