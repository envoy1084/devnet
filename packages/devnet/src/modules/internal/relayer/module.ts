/**
 * The relayer as a process module: its engine over the devnet's chains, the relayer key funded on every destination,
 * its isolation participant, and `devnet.relayer` on both handles.
 *
 * @since 0.0.1
 */
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import { keccak256, parseEther, toHex } from "viem"
import { privateKeyToAccount } from "viem/accounts"

import type * as DevnetError from "../../../effect/DevnetError.ts"
import type { ModuleInstance, ModuleRunner, ModuleRuntimeContext } from "../../../effect/internal/moduleTypes.ts"
import type * as Relayer from "../../../effect/Relayer.ts"
import type * as Route from "../../../effect/Route.ts"
import { makeEngine } from "./engine.ts"

/**
 * The relayer's key: deterministic, funded on every destination chain at start.
 *
 * @internal
 */
export const relayerAccount = privateKeyToAccount(keccak256(toHex("devnet/relayer")))

/**
 * What the module takes, after `relayer()` flattened its routes.
 *
 * @internal
 */
export interface ModuleOptions {
  readonly routes: ReadonlyArray<Route.Any>
  readonly mode?: Relayer.Mode | undefined
  readonly maxFlushRounds?: number | undefined
  readonly deliveryTimeout?: Duration.Input | undefined
}

/**
 * The Promise relayer over a running engine.
 *
 * @internal
 */
export const promiseRelayer = (service: Relayer.Service, run: ModuleRunner) => ({
  routes: service.routes,
  flush: (
    options?: { readonly route?: string | ReadonlyArray<string> | undefined; readonly signal?: AbortSignal | undefined }
  ) => run(service.flush({ route: options?.route }), { signal: options?.signal }),
  scan: (options?: { readonly route?: string | ReadonlyArray<string> | undefined }) =>
    run(service.scan({ route: options?.route })),
  pending: (filter?: Relayer.MessageFilter) => run(service.pending(filter)),
  messages: (filter?: Relayer.MessageFilter) => run(service.messages(filter)),
  deliver: (message: Relayer.Message | `0x${string}`) => run(service.deliver(message)),
  drop: (message: Relayer.Message | `0x${string}`, options?: { readonly reason?: string | undefined }) =>
    run(service.drop(message, options)),
  waitFor: (
    filter: Relayer.MessageFilter,
    options: { readonly timeout: Duration.Input; readonly signal?: AbortSignal | undefined }
  ) => run(service.waitFor(filter, { timeout: options.timeout }), { signal: options.signal }),
  mode: () => run(service.mode),
  setMode: (mode: Relayer.Mode) => run(service.setMode(mode)),
  events: () => Stream.toAsyncIterable(service.events),
  propose: (options: { readonly route: string; readonly l2BlockNumber?: bigint | undefined }) =>
    run(service.propose(options))
})

const start = Effect.fnUntraced(function*(context: ModuleRuntimeContext, options: ModuleOptions, fund: boolean) {
  const endpoint = (name: string): Route.Endpoint => {
    const handle = context.chain(name)
    return { name, chainId: handle.chainId, handle }
  }
  if (fund) {
    // Chains on another engine (nitro) have no balance cheats: their routes fund the relayer in their setup.
    for (const destination of new Set(options.routes.map((route) => route.destination))) {
      const handle = endpoint(destination).handle
      if (handle.transport.engine !== undefined) continue
      yield* handle.setBalance({ address: relayerAccount.address, value: parseEther("10000") })
    }
  }
  const engine = yield* makeEngine({
    routes: options.routes,
    endpoint,
    relayer: relayerAccount,
    mode: options.mode ?? "manual",
    maxFlushRounds: options.maxFlushRounds ?? 16,
    deliveryTimeout: options.deliveryTimeout ?? "10 seconds",
    setup: fund
  })
  return {
    devnet: () => ({ relayer: engine.service }),
    promiseDevnet: (run) => ({ relayer: promiseRelayer(engine.service, run) }),
    participants: [engine.participant]
  } satisfies ModuleInstance
})

/**
 * Starts the relayer on a devnet that starts its chains: the relayer key is funded before the baseline.
 *
 * @internal
 */
export const startRelayer = (
  context: ModuleRuntimeContext,
  options: ModuleOptions
): Effect.Effect<ModuleInstance, DevnetError.DevnetError, Scope.Scope> => start(context, options, true)

/**
 * Starts the relayer in a worker attached to a running devnet: its own engine, cursors at the current heads.
 *
 * @internal
 */
export const attachRelayer = (
  context: ModuleRuntimeContext,
  options: ModuleOptions
): Effect.Effect<ModuleInstance, DevnetError.DevnetError, Scope.Scope> => start(context, options, false)
