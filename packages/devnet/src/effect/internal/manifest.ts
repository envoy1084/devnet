/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { createRequire } from "node:module"

import type * as DevnetError from "../DevnetError.ts"
import type { RunningChain } from "./chainHandle.ts"
import type { AnyProcessModule, ModuleInstance } from "./moduleTypes.ts"

// `src/effect/internal` and `dist/effect/internal` are both three levels below the package root.
/**
 * The devnet package version, recorded in manifests and state files.
 *
 * @internal
 */
export const packageVersion: string =
  (createRequire(import.meta.url)("../../../package.json") as { version: string }).version

const Account = Schema.Struct({ address: Schema.String, privateKey: Schema.String })

const ManifestChain = Schema.Struct({
  chainId: Schema.Number,
  family: Schema.String,
  hardfork: Schema.String,
  parent: Schema.optionalKey(Schema.String),
  /** Local URLs only: a fork's upstream never appears. */
  rpcUrl: Schema.String,
  wsUrl: Schema.String,
  /** `anvil_metadata.instanceId`: attach checks that the node at `rpcUrl` is still this one. */
  instanceId: Schema.String,
  accounts: Schema.Array(Account),
  /** The chain's baseline as a state file (`<name>.state.json.gz`), which isolated copies start from. */
  state: Schema.optionalKey(Schema.String),
  modules: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Unknown))
})

/**
 * A running devnet, described for another process: what `Devnet.layerAttach` needs to use it without starting
 * anything. JSON and structured-clone safe.
 *
 * @since 0.0.1
 */
export const Manifest = Schema.Struct({
  format: Schema.Literal(1),
  devnet: Schema.String,
  /** `Devnet.fingerprint` of the declaration it was started from. */
  fingerprint: Schema.String,
  devnetVersion: Schema.String,
  anvil: Schema.Struct({ version: Schema.String, commit: Schema.optionalKey(Schema.String) }),
  chains: Schema.Record(Schema.String, ManifestChain)
})

/** @since 0.0.1 */
export type Manifest = typeof Manifest.Type

/**
 * Describes a started devnet. Each chain's instance id is read now, so a manifest taken after a restart names the
 * new node.
 *
 * @internal
 */
export const describe = (started: {
  readonly identifier: string
  readonly fingerprint: string
  /** The chain names in declaration order, which the manifest keeps. */
  readonly order: ReadonlyArray<string>
  readonly chains: ReadonlyMap<string, RunningChain>
  readonly modules: ReadonlyArray<AnyProcessModule>
  readonly instances: ReadonlyMap<string, ModuleInstance>
  /** The path of a chain's baseline state file, when the devnet has a baseline. */
  readonly state?: ((chain: string) => Effect.Effect<string, DevnetError.DevnetError>) | undefined
}): Effect.Effect<Manifest, DevnetError.DevnetError> =>
  Effect.gen(function*() {
    const entries = yield* Effect.forEach(started.order, (name) => {
      const running = started.chains.get(name)!
      const state = started.state === undefined ? Effect.succeed(undefined) : started.state(name)
      return Effect.map(Effect.all([running.instanceId, state]), ([instanceId, statePath]) => {
        const { handle } = running
        const modules = started.modules
          .filter((module) => module.chains.includes(name))
          .flatMap((module) => {
            const entry = started.instances.get(module.name)?.manifest?.(name)
            return entry === undefined ? [] : [[module.name, entry] as const]
          })
        return [name, {
          chainId: handle.chainId,
          family: handle.family,
          hardfork: handle.hardfork,
          ...(handle.parent === undefined ? {} : { parent: handle.parent }),
          rpcUrl: handle.rpcUrl,
          wsUrl: handle.wsUrl,
          instanceId,
          accounts: handle.accounts.map((account, index) => ({
            address: account.address,
            privateKey: running.privateKeys[index]!
          })),
          ...(statePath === undefined ? {} : { state: statePath }),
          modules: Object.fromEntries(modules)
        }] as const
      })
    })
    const first = started.chains.get(started.order[0]!)
    return {
      format: 1,
      devnet: started.identifier,
      fingerprint: started.fingerprint,
      devnetVersion: packageVersion,
      anvil: {
        version: first?.anvil.version ?? "unknown",
        ...(first?.anvil.commit === undefined ? {} : { commit: first.anvil.commit })
      },
      chains: Object.fromEntries(entries)
    } satisfies Manifest
  })
