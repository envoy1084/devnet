/**
 * The `aa` module's start half, run in every process that starts or attaches to the devnet: a bundler, the mock
 * paymaster and the per-chain server, registered with the devnet's isolation. It writes nothing to the chain but
 * paymaster deposit top-ups, which are storage writes.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as HttpRouter from "effect/http/HttpRouter"
import type * as Layer from "effect/Layer"
import type { Address, Transport } from "viem"
import { createBundlerClient, createPaymasterClient, type SmartAccount } from "viem/account-abstraction"

import * as Bundler from "../../../effect/Bundler.ts"
import type * as Chain from "../../../effect/Chain.ts"
import * as DevnetError from "../../../effect/DevnetError.ts"
import type { ModuleInstance, ModuleRunner, ModuleRuntimeContext } from "../../../effect/internal/moduleTypes.ts"
import type * as Isolation from "../../../effect/Isolation.ts"
import type { EntryPointVersion } from "./catalogue.ts"
import { type Options, paymasterOptions } from "./options.ts"
import type * as Policies from "./paymaster/policies.ts"
import * as Paymaster from "./paymaster/server.ts"
import { serve } from "./server.ts"
import { selectionOf } from "./setup.ts"

type PaymasterState = Effect.Success<ReturnType<typeof Paymaster.make>> & {
  readonly url: string
  readonly addresses: Readonly<Record<string, Address>>
}

interface ChainState {
  readonly chain: Chain.Handle<string, any>
  readonly kind: Bundler.Kind
  readonly started: Bundler.Started | undefined
  readonly url: string
  readonly paymaster: PaymasterState | undefined
}

/**
 * How a bundler client pays: sponsored by the mock paymaster (`true`, or under a named policy), or in an ERC-20
 * token it quotes.
 *
 * @internal
 */
export type Sponsor = boolean | { readonly policy?: string | undefined } | { readonly token: Address }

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

const paymasterContext = (sponsor: Sponsor) =>
  sponsor === true || sponsor === false ? undefined : "token" in sponsor
    ? { token: sponsor.token }
    : sponsor.policy === undefined
    ? undefined
    : { sponsorshipPolicyId: sponsor.policy }

const clientOf =
  (state: ChainState, started: Bundler.Started) =>
  <account extends SmartAccount | undefined = undefined>(
    options?: { readonly account?: account | undefined; readonly sponsor?: Sponsor | undefined }
  ) => {
    const sponsor = options?.sponsor ?? false
    if (sponsor !== false && state.paymaster === undefined) {
      throw new Error("aa: sponsor needs the paymaster, which this chain's aa module turned off")
    }
    return createBundlerClient({
      client: state.chain.client as never,
      transport: started.transport,
      account: options?.account as account,
      pollingInterval: 50,
      ...(sponsor === false ? {} : {
        paymaster: createPaymasterClient({ transport: state.paymaster!.transport }),
        paymasterContext: paymasterContext(sponsor)
      })
    })
  }

const paymasterFields = (state: ChainState, run: ModuleRunner | undefined) => {
  const paymaster = state.paymaster
  if (paymaster === undefined) return undefined
  return {
    url: paymaster.url,
    transport: paymaster.transport,
    addresses: paymaster.addresses,
    client: () => createPaymasterClient({ transport: paymaster.transport }),
    setPolicy: run === undefined
      ? (policy: Policies.Policy) => paymaster.setPolicy(policy)
      : (policy: Policies.Policy, options?: { readonly signal?: AbortSignal | undefined }) =>
        run(paymaster.setPolicy(policy), options)
  }
}

const bundlerFields = (state: ChainState, run: ModuleRunner | undefined) => {
  const started = state.started
  if (started === undefined) return undefined
  return {
    kind: state.kind,
    url: state.url,
    transport: started.transport as Transport,
    entryPoints: started.entryPoints,
    flush: run === undefined
      ? started.flush
      : (options?: { readonly signal?: AbortSignal | undefined }) => run(started.flush, options),
    client: clientOf(state, started)
  }
}

/**
 * Starts the bundler and the server on each of the module's chains.
 *
 * @internal
 */
export const start = Effect.fnUntraced(function*(context: ModuleRuntimeContext, options: Options) {
  const { versions } = selectionOf(options)
  const declaration = yield* bundlerDeclaration(options.bundler)
  const paymasterConfig = paymasterOptions(options)
  const states = new Map<string, ChainState>()
  const participants: Array<Isolation.Participant> = []
  for (const name of context.chains) {
    const chain = context.chain(name)
    const data = context.outputs("aa", name) as {
      readonly entryPoints: Readonly<Record<string, { readonly address: Address }>>
      readonly paymasters: Readonly<Record<string, Address>>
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
    states.set(name, {
      chain,
      kind: declaration?.kind ?? "dev",
      started,
      url: started?.url ?? `${base}/bundler`,
      paymaster: paymaster === undefined
        ? undefined
        : { ...paymaster, url: `${base}/paymaster`, addresses: data.paymasters }
    })
  }
  const stateOf = (name: string) => states.get(name)!
  return {
    chain: (name) => ({
      bundler: bundlerFields(stateOf(name), undefined),
      paymaster: paymasterFields(stateOf(name), undefined)
    }),
    promise: (name, run) => ({
      bundler: bundlerFields(stateOf(name), run),
      paymaster: paymasterFields(stateOf(name), run)
    }),
    participants
  } satisfies ModuleInstance
})
