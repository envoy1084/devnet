/**
 * The `aa` module's start half, run in every process that starts or attaches to the devnet: a bundler and the
 * per-chain server, registered with the devnet's isolation. It writes nothing to the chain.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as HttpRouter from "effect/http/HttpRouter"
import type * as Layer from "effect/Layer"
import type { Address, Transport } from "viem"
import { createBundlerClient, type SmartAccount } from "viem/account-abstraction"

import * as Bundler from "../../../effect/Bundler.ts"
import type * as Chain from "../../../effect/Chain.ts"
import * as DevnetError from "../../../effect/DevnetError.ts"
import type { ModuleInstance, ModuleRunner, ModuleRuntimeContext } from "../../../effect/internal/moduleTypes.ts"
import type * as Isolation from "../../../effect/Isolation.ts"
import type { EntryPointVersion } from "./catalogue.ts"
import type { Options } from "./options.ts"
import { serve } from "./server.ts"
import { selectionOf } from "./setup.ts"

interface ChainState {
  readonly chain: Chain.Handle<string, any>
  readonly kind: Bundler.Kind
  readonly started: Bundler.Started | undefined
  readonly url: string
}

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

const clientOf =
  (state: ChainState, started: Bundler.Started) =>
  <account extends SmartAccount | undefined = undefined>(options?: { readonly account?: account | undefined }) =>
    createBundlerClient({
      client: state.chain.client as never,
      transport: started.transport,
      account: options?.account as account,
      pollingInterval: 50
    })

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
  const states = new Map<string, ChainState>()
  const participants: Array<Isolation.Participant> = []
  for (const name of context.chains) {
    const chain = context.chain(name)
    const data = context.outputs("aa", name) as {
      readonly entryPoints: Readonly<Record<string, { readonly address: Address }>>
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
    const base = yield* serve(routes)
    states.set(name, {
      chain,
      kind: declaration?.kind ?? "dev",
      started,
      url: started?.url ?? `${base}/bundler`
    })
  }
  const stateOf = (name: string) => states.get(name)!
  return {
    chain: (name) => ({ bundler: bundlerFields(stateOf(name), undefined) }),
    promise: (name, run) => ({ bundler: bundlerFields(stateOf(name), run) }),
    participants
  } satisfies ModuleInstance
})
