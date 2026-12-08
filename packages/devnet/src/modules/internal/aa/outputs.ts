/**
 * What `aa`'s start half puts on `devnet.<chain>.aa`, in its Effect form and, with a runner, its Promise form.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Address, custom, type Transport } from "viem"
import {
  createBundlerClient,
  createPaymasterClient,
  formatUserOperationRequest,
  type SmartAccount,
  type UserOperation
} from "viem/account-abstraction"

import type * as Bundler from "../../../effect/Bundler.ts"
import type * as Chain from "../../../effect/Chain.ts"
import type { ValidationReport } from "../../../effect/DevBundler.ts"
import * as DevnetError from "../../../effect/DevnetError.ts"
import { reportFromJson } from "../../../effect/internal/bundler/erc7562/report.ts"
import type { ModuleRunner } from "../../../effect/internal/moduleTypes.ts"
import type { AccountHelpers } from "./accounts/helpers.ts"
import type * as Policies from "./paymaster/policies.ts"
import type { Sponsor, UserOperations } from "./userOperations.ts"

/**
 * The paymaster as the chain's fields see it: the in-process one, or a client on the main process's.
 *
 * @internal
 */
export interface PaymasterState {
  readonly url: string
  readonly transport: Transport
  readonly addresses: Readonly<Record<string, Address>>
  readonly setPolicy: (policy: Policies.Policy) => Effect.Effect<void, DevnetError.DevnetError>
}

/** @internal */
export interface ChainState {
  readonly chain: Chain.Handle<string, any>
  readonly kind: Bundler.Kind
  readonly started: Bundler.Started | undefined
  readonly url: string
  readonly paymaster: PaymasterState | undefined
  readonly accounts: AccountHelpers
  readonly operations: UserOperations
  readonly upkeep: Effect.Effect<void, unknown>
}

type CallOptions = { readonly signal?: AbortSignal | undefined } | undefined

const paymasterContext = (sponsor: Exclude<Sponsor, boolean>) =>
  "token" in sponsor
    ? { token: sponsor.token }
    : sponsor.policy === undefined
    ? undefined
    : { sponsorshipPolicyId: sponsor.policy }

// The bundler's transport, flushing it before the first receipt request for each operation: code that sends and then
// waits sees `manual` or `auto` bundling land as `immediate` would.
const flushingOnReceipt = (started: Bundler.Started): Transport => {
  const flushed = new Set<string>()
  return custom({
    request: async (args: { readonly method: string; readonly params?: unknown }) => {
      const hash = Array.isArray(args.params) ? String(args.params[0]) : ""
      if (args.method === "eth_getUserOperationReceipt" && !flushed.has(hash)) {
        flushed.add(hash)
        await Effect.runPromise(started.flush)
      }
      return started.transport({ retryCount: 0 }).request(args as never)
    }
  }, { retryCount: 0 })
}

/**
 * A viem bundler client on the chain, paying through the paymaster when `sponsor` asks.
 *
 * @internal
 */
export const clientOf =
  (state: ChainState, started: Bundler.Started) =>
  <account extends SmartAccount | undefined = undefined>(
    options?: {
      readonly account?: account | undefined
      readonly sponsor?: Sponsor | undefined
      readonly bundleOnReceipt?: boolean | undefined
    }
  ) => {
    const sponsor = options?.sponsor ?? false
    if (sponsor !== false && state.paymaster === undefined) {
      throw new Error("aa: sponsor needs the paymaster, which this chain's aa module turned off")
    }
    return createBundlerClient({
      client: state.chain.client as never,
      transport: options?.bundleOnReceipt === true ? flushingOnReceipt(started) : started.transport,
      account: options?.account as account,
      pollingInterval: 50,
      ...(sponsor === false ? {} : {
        paymaster: createPaymasterClient({ transport: state.paymaster!.transport }),
        paymasterContext: sponsor === true ? undefined : paymasterContext(sponsor)
      })
    })
  }

// An Effect member as it is (`run` undefined), or as a Promise member under the handle's rejection contract.
const member = <A, B, E>(run: ModuleRunner | undefined, f: (argument: A) => Effect.Effect<B, E>) =>
  run === undefined ? f : (argument: A, options?: CallOptions) => run(f(argument), options)

// Full validation on the dev bundler, through its transport (so an attached worker reaches the main process's).
const validateWith = (state: ChainState, started: Bundler.Started) =>
(
  userOperation: UserOperation,
  options: { readonly entryPoint: Address }
): Effect.Effect<ValidationReport, DevnetError.DevnetError> =>
  state.kind !== "dev"
    ? Effect.fail(
      new DevnetError.DevnetError({
        module: "aa",
        method: "validate",
        chain: state.chain.name,
        reason: new DevnetError.Unsupported({ capability: "validate", engine: `the ${state.kind} bundler` })
      })
    )
    : Effect.tryPromise({
      try: () =>
        started.transport({}).request({
          method: "devnet_validateUserOperation" as never,
          params: [formatUserOperationRequest(userOperation), options.entryPoint] as never
        }),
      catch: (cause) => {
        const { code, details } = cause as { readonly code?: number; readonly details?: string }
        return new DevnetError.DevnetError({
          module: "aa",
          method: "validate",
          chain: state.chain.name,
          reason: new DevnetError.UserOperationFailed({ code, reason: details, entryPoint: options.entryPoint, cause })
        })
      }
    }).pipe(Effect.map(reportFromJson))

const bundlerFields = (state: ChainState, run: ModuleRunner | undefined) => {
  const started = state.started
  if (started === undefined) return undefined
  const validate = validateWith(state, started)
  return {
    kind: state.kind,
    url: state.url,
    transport: started.transport,
    entryPoints: started.entryPoints,
    flush: run === undefined ? started.flush : (options?: CallOptions) => run(started.flush, options),
    validate: run === undefined
      ? validate
      : (userOperation: UserOperation, options: { readonly entryPoint: Address } & CallOptions) =>
        run(validate(userOperation, options), options),
    client: clientOf(state, started)
  }
}

const paymasterFields = (state: ChainState, run: ModuleRunner | undefined) => {
  const paymaster = state.paymaster
  if (paymaster === undefined) return undefined
  return {
    url: paymaster.url,
    transport: paymaster.transport,
    addresses: paymaster.addresses,
    client: () => createPaymasterClient({ transport: paymaster.transport }),
    setPolicy: member(run, (policy: Policies.Policy) => paymaster.setPolicy(policy))
  }
}

const accountFields = (state: ChainState, run: ModuleRunner | undefined) =>
  Object.fromEntries(
    Object.entries(state.accounts).map(([name, make]) => [
      name,
      member(run, make as (options: unknown) => Effect.Effect<SmartAccount, unknown>)
    ])
  )

/**
 * The fields of `devnet.<chain>.aa` the start half adds.
 *
 * @internal
 */
export const chainFields = (state: ChainState, run: ModuleRunner | undefined) => ({
  bundler: bundlerFields(state, run),
  paymaster: paymasterFields(state, run),
  accounts: accountFields(state, run),
  sendUserOperation: member(run, state.operations.sendUserOperation),
  deploy: member(run, state.operations.deploy),
  upkeep: run === undefined ? state.upkeep : (options?: CallOptions) => run(state.upkeep, options)
})
