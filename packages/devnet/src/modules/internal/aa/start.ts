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
import * as Stream from "effect/Stream"
import type { Address } from "viem"
import type { SmartAccount } from "viem/account-abstraction"

import * as Bundler from "../../../effect/Bundler.ts"
import * as DevnetError from "../../../effect/DevnetError.ts"
import type { ManifestEntry, ModuleInstance, ModuleRuntimeContext } from "../../../effect/internal/moduleTypes.ts"
import type * as Isolation from "../../../effect/Isolation.ts"
import type * as Logs from "../../../effect/Logs.ts"
import { accountHelpers } from "./accounts/helpers.ts"
import type { EntryPointVersion } from "./catalogue.ts"
import { topUp } from "./deposits.ts"
import { defaultDeposit, defaultThreshold, type Options, paymasterOptions } from "./options.ts"
import { chainFields, type ChainState, clientOf, type PaymasterState } from "./outputs.ts"
import * as Paymaster from "./paymaster/server.ts"
import { type AaEntry, controlRoutes, remoteBundler, remotePaymaster } from "./remote.ts"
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
 */
const bundlerDeclaration = (
  value: unknown
): Effect.Effect<Bundler.Declaration | undefined, DevnetError.DevnetError> => {
  if (value === undefined || value === "dev") return Effect.succeed(Bundler.dev())
  if (value === "none") return Effect.succeed(undefined)
  return Bundler.isDeclaration(value) ? Effect.succeed(value) : Effect.fail(invalidBundler(value))
}

interface ChainData {
  readonly entryPoints: Readonly<Record<string, { readonly address: Address }>>
  readonly paymasters: Readonly<Record<string, Address>>
  readonly addresses: Readonly<Record<string, Address>>
}

// The chain's state from its bundler and paymaster, wherever they run.
const chainState = (
  context: ModuleRuntimeContext,
  options: Options,
  name: string,
  parts: {
    readonly started: Bundler.Started | undefined
    readonly kind: Bundler.Kind
    readonly url: string
    readonly paymaster: PaymasterState | undefined
  }
): ChainState => {
  const { accounts, versions } = selectionOf(options)
  const chain = context.chain(name)
  const data = context.outputs("aa", name) as ChainData
  const paymasterConfig = paymasterOptions(options)
  const entryPoints = entryPointsOf(versions, data)
  const deposit = {
    amount: paymasterConfig?.deposit?.initial ?? defaultDeposit,
    threshold: paymasterConfig?.deposit?.threshold ?? defaultThreshold
  }
  const upkeep = parts.paymaster === undefined ? Effect.void : chain.use(async (client) => {
    for (const { address, version } of entryPoints) {
      const account = data.paymasters[version]
      if (account !== undefined) await topUp(client, { entryPoint: address, version, account, ...deposit })
    }
  })
  const { started } = parts
  // The client needs the finished state (for its paymaster), and the state holds the operations that use the client.
  let state: ChainState | undefined
  const client = started === undefined
    ? undefined
    : (clientOptions: { readonly account: SmartAccount; readonly sponsor?: Sponsor | undefined }) =>
      clientOf(state!, started)(clientOptions)
  state = {
    chain,
    kind: parts.kind,
    started,
    url: parts.url,
    paymaster: parts.paymaster,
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
  return state
}

const entryPointsOf = (versions: ReadonlyArray<EntryPointVersion>, data: ChainData) =>
  versions.map((version) => ({ version, address: data.entryPoints[version]!.address }))

const instanceOf = (
  states: ReadonlyMap<string, ChainState>,
  extra: Pick<ModuleInstance, "participants" | "manifest" | "logs">
): ModuleInstance => ({
  chain: (name) => chainFields(states.get(name)!, undefined),
  promise: (name, run) => chainFields(states.get(name)!, run),
  ...extra
})

/**
 * Starts the bundler, the paymaster and the server on each of the module's chains, and records their URLs for
 * workers.
 *
 * @internal
 */
export const start = Effect.fnUntraced(function*(context: ModuleRuntimeContext, options: Options) {
  const { versions } = selectionOf(options)
  const declaration = yield* bundlerDeclaration(options.bundler)
  const paymasterConfig = paymasterOptions(options)
  const states = new Map<string, ChainState>()
  const entries = new Map<string, AaEntry>()
  const participants: Array<Isolation.Participant> = []
  const logs: Array<Stream.Stream<Logs.LogLine>> = []
  for (const name of context.chains) {
    const chain = context.chain(name)
    const data = context.outputs("aa", name) as ChainData
    const entryPoints = entryPointsOf(versions, data)
    const routes: Array<Layer.Layer<never, never, HttpRouter.HttpRouter>> = []
    let started: Bundler.Started | undefined
    if (declaration !== undefined) {
      const backend = yield* Bundler.backendOf(declaration)
      started = yield* backend.start({ chain, entryPoints, options: declaration.options })
      if (started.routes !== undefined) routes.push(started.routes("/bundler"))
      if (started.participant !== undefined) participants.push(started.participant)
      if (started.logs !== undefined) logs.push(started.logs)
      routes.push(controlRoutes(started))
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
    const url = started?.url ?? `${base}/bundler`
    const paymasterState: PaymasterState | undefined = paymaster === undefined ? undefined : {
      url: `${base}/paymaster`,
      transport: paymaster.transport,
      addresses: data.paymasters,
      setPolicy: paymaster.setPolicy
    }
    states.set(
      name,
      chainState(context, options, name, {
        started,
        kind: declaration?.kind ?? "dev",
        url,
        paymaster: paymasterState
      })
    )
    entries.set(name, {
      base,
      bundler: started === undefined ? undefined : url,
      paymaster: paymasterState?.url,
      kind: declaration?.kind ?? "dev"
    })
  }
  return instanceOf(states, {
    participants,
    manifest: (name) => ({ ...entries.get(name)! }),
    logs: Stream.mergeAll(logs, { concurrency: "unbounded" })
  })
})

/**
 * Builds the same fields in a worker on the bundler and paymaster the main process serves: nothing starts, and their
 * state is reverted with the chains by the process that owns them.
 *
 * @internal
 */
export const attach = Effect.fnUntraced(function*(
  context: ModuleRuntimeContext,
  options: Options,
  entries: Readonly<Record<string, ManifestEntry>>
) {
  const { versions } = selectionOf(options)
  const states = new Map<string, ChainState>()
  for (const name of context.chains) {
    const entry = entries[name] as unknown as AaEntry | undefined
    if (entry === undefined || entry.base === undefined) {
      return yield* new DevnetError.DevnetError({
        module: "aa",
        method: "attach",
        reason: new DevnetError.ModuleFailed({
          module: "aa",
          chain: name,
          phase: "Attach",
          cause: new Error("the manifest has no aa entry for this chain; restart the run")
        })
      })
    }
    const data = context.outputs("aa", name) as ChainData
    const started = entry.bundler === undefined
      ? undefined
      : remoteBundler({ ...entry, bundler: entry.bundler }, entryPointsOf(versions, data))
    states.set(
      name,
      chainState(context, options, name, {
        started,
        kind: entry.kind,
        url: entry.bundler ?? `${entry.base}/bundler`,
        paymaster: entry.paymaster === undefined ? undefined : remotePaymaster(entry.paymaster, data.paymasters)
      })
    )
  }
  return instanceOf(states, {})
})
