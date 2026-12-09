/**
 * Process modules: processes that run next to a devnet's chains, such as a bundler, a relayer or an indexer.
 *
 * A module is defined once with `Module.define<Contribution>()({ name, start })` and enabled on chains with its
 * options (`Devnet.make(id).add(chains).enable(indexer({ chains: ["app"], … }))`, or `modules` in `Devnet.define`). It starts after its chains and the modules it depends
 * on, and contributes fields to its chains' handles, services, isolation participants, logs and manifest entries.
 * The `Contribution` type says what the fields are, so `handle.app.indexer` is typed.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Predicate from "effect/Predicate"

import type { Capability } from "./internal/chainConfig.ts"
import * as ModuleTypes from "./internal/moduleTypes.ts"

/**
 * A process module enabled on some chains, with its options.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Module<
  Name extends string = string,
  C extends ModuleTypes.Contribution = ModuleTypes.Contribution,
  Chains extends string = string,
  Options = unknown,
  Caps extends Capability = never,
  R = never
> = ModuleTypes.ProcessModule<Name, C, Chains, Options, Caps, R>

/**
 * What a module adds to the types of its chains' handles, as a type-level function of the devnet, the chain and the
 * options (`this["Chain"]`, `this["Options"]`): `effect` for the Effect handle, `promise` for the Promise one.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Contribution = ModuleTypes.Contribution

/**
 * What a started module gives the devnet.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Instance = ModuleTypes.ModuleInstance

/**
 * What a module gets when it starts.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type StartContext = ModuleTypes.ModuleRuntimeContext

/**
 * Runs an effect for a module's Promise field, under the Promise handle's rejection contract.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Runner = ModuleTypes.ModuleRunner

/**
 * What a module records about itself on one chain, for workers that attach.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ManifestEntry = ModuleTypes.ManifestEntry

/**
 * Defines a process module.
 *
 * **Details**
 *
 * `start` runs in a scope that lives as long as the devnet: processes it starts there stop with it. It returns an
 * `Instance`: `chain(name)` gives the fields added to each of its chains' handles. `attach`, when given, builds the
 * same instance in a worker from the manifest entries `manifest` returned, without starting anything; a module
 * without it cannot be attached to.
 *
 * **Example** (A module that adds a field to its chains)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Module } from "devnet/effect"
 *
 * interface Greeter extends Module.Contribution {
 *   readonly effect: { readonly greeting: string }
 *   readonly promise: { readonly greeting: string }
 * }
 *
 * export const greeter = Module.define<Greeter>()({
 *   name: "greeter",
 *   start: (context, options: { readonly word: string }) =>
 *     Effect.succeed({ chain: (chain) => ({ greeting: `${options.word}, ${chain}` }) })
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const define = ModuleTypes.define

/**
 * Checks whether a value is a module (a process module or a setup module).
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isModule = (u: unknown): u is ModuleTypes.AnyModule =>
  Predicate.hasProperty(u, "_tag") && (u._tag === "ProcessModule" || u._tag === "SetupModule")
