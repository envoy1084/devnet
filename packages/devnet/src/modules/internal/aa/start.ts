/**
 * The `aa` module's start half, run in every process that starts or attaches to the devnet: a bundler, the mock
 * paymaster and the per-chain server, registered with the devnet's isolation, and the account helpers. It writes
 * nothing to the chain but paymaster deposit top-ups, which are storage writes.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as HttpRouter from "effect/http/HttpRouter"
import type * as Layer from "effect/Layer"
import type { Address } from "viem"
import type { SmartAccount } from "viem/account-abstraction"

import * as Bundler from "../../../effect/Bundler.ts"
import * as DevnetError from "../../../effect/DevnetError.ts"
import type { ModuleInstance, ModuleRuntimeContext } from "../../../effect/internal/moduleTypes.ts"
import type * as Isolation from "../../../effect/Isolation.ts"
import { accountHelpers } from "./accounts/helpers.ts"
import type { EntryPointVersion } from "./catalogue.ts"
import { topUp } from "./deposits.ts"
import { defaultDeposit, defaultThreshold, type Options, paymasterOptions } from "./options.ts"
import { chainFields, type ChainState, clientOf } from "./outputs.ts"
import * as Paymaster from "./paymaster/server.ts"
import { serve } from "./server.ts"
import { selectionOf } from "./setup.ts"
import { type Sponsor, userOperations } from "./userOperations.ts"

const invalidBundler = (value: unknown) =>
  new DevnetError.DevnetError({
    module: "aa",
    method: "start",
    reason: new DevnetError.InvalidConfig({
      path: "aa.bundler",
      description: `must be "dev", "none" or a Bundler declaration, not ${JSON.stringify(value)}`
    })
  })

/**
 * The bundler declaration of an options value: `undefined` for `"none"`.
 *
 * @internal
 */
export const bundlerDeclaration = (
  value: unknown
): Effect.Effect<Bundler.Declaration | undefined, DevnetError.DevnetError> => {
  if (value === undefined || value === "dev") return Effect.succeed(Bundler.dev())
  if (value === "none") return Effect.succeed(undefined)
  return Bundler.isDeclaration(value) ? Effect.succeed(value) : Effect.fail(invalidBundler(value))
}

/**
 * Starts the bundler and the server on each of the module's chains.
 *
 * @internal
 */
export const start = Effect.fnUntraced(function*(context: ModuleRuntimeContext, options: Options) {
  const { accounts, versions } = selectionOf(options)
  const declaration = yield* bundlerDeclaration(options.bundler)
  const paymasterConfig = paymasterOptions(options)
  const states = new Map<string, ChainState>()
  const participants: Array<Isolation.Participant> = []
  for (const name of context.chains) {
    const chain = context.chain(name)
    const data = context.outputs("aa", name) as {
      readonly entryPoints: Readonly<Record<string, { readonly address: Address }>>
      readonly paymasters: Readonly<Record<string, Address>>
      readonly addresses: Readonly<Record<string, Address>>
    }
    const entryPoints = versions.map((version: EntryPointVersion) => ({
      version,
      address: data.entryPoints[version]!.address
    }))
    const routes: Array<Layer.Layer<never, never, HttpRouter.HttpRouter>> = []
    let started: Bundler.Started | undefined
    if (declaration !== undefined) {
      const backend = yield* Bundler.backendOf(declaration)
      started = yield* backend.start({ chain, entryPoints, options: declaration.options })
      if (started.routes !== undefined) routes.push(started.routes("/bundler"))
      if (started.participant !== undefined) participants.push(started.participant)
    }
    const paymaster = paymasterConfig === undefined ? undefined : yield* Paymaster.make({
      chain,
      entryPoints,
      paymasters: data.paymasters,
      options: paymasterConfig,
      bundler: started?.transport
    })
    if (paymaster !== undefined) {
      routes.push(paymaster.routes("/paymaster"))
      participants.push(paymaster.participant)
    }
    const base = yield* serve(routes)
    const paymasterState = paymaster === undefined
      ? undefined
      : { ...paymaster, url: `${base}/paymaster`, addresses: data.paymasters }
    const deposit = {
      amount: paymasterConfig?.deposit?.initial ?? defaultDeposit,
      threshold: paymasterConfig?.deposit?.threshold ?? defaultThreshold
    }
    const upkeep = paymasterState === undefined ? Effect.void : chain.use(async (client) => {
      for (const { address, version } of entryPoints) {
        const account = data.paymasters[version]
        if (account !== undefined) await topUp(client, { entryPoint: address, version, account, ...deposit })
      }
    })
    // The client needs the finished state (for its paymaster), and the state holds the operations that use the client.
    let state: ChainState | undefined
    const client = started === undefined
      ? undefined
      : (clientOptions: { readonly account: SmartAccount; readonly sponsor?: Sponsor | undefined }) =>
        clientOf(state!, started)(clientOptions)
    state = {
      chain,
      kind: declaration?.kind ?? "dev",
      started,
      url: started?.url ?? `${base}/bundler`,
      paymaster: paymasterState,
      accounts: accountHelpers({ chain, versions, accounts, addresses: data.addresses }),
      operations: userOperations({
        chain,
        client,
        flush: started?.flush ?? Effect.void,
        senderCreators: Object.fromEntries(
          versions.map((version) => [version, data.addresses[`entrypoint@${version}/senderCreator`]!])
        )
      }),
      upkeep
    }
    states.set(name, state)
  }
  const stateOf = (name: string) => states.get(name)!
  return {
    chain: (name) => chainFields(stateOf(name), undefined),
    promise: (name, run) => chainFields(stateOf(name), run),
    participants
  } satisfies ModuleInstance
})
