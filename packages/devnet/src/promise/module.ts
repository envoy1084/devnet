/**
 * Setup modules for the Promise API: `module` for one devnet, `defineModule` for a reusable one.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type * as ModuleTypes from "../effect/internal/moduleTypes.ts"
import type * as ContextTypes from "../effect/internal/setupContextTypes.ts"
import * as Internal from "../effect/internal/setupModule.ts"

/**
 * Declares a setup module for one devnet: `setup` runs once on each of its chains and returns data (contracts it
 * deployed, addresses, numbers); `expose` turns the data into helpers.
 *
 * **Details**
 *
 * The outputs appear at `devnet.<chain>.<name>` on the chains it lists, and every labelled contract also at
 * `devnet.<chain>.contracts.<label>`. `setup` may return a Promise or an Effect. Its data must be JSON-safe
 * (bigints and `ContractRef`s included): it is cached with the chain's state and sent to workers. Without `version`,
 * the cache key includes the text of `setup`, so editing it rebuilds the module and the ones after it.
 *
 * **Gotchas**
 *
 * - `deploy` uses CREATE2, so `msg.sender` in a constructor is the CREATE2 factory: pass an owner explicitly, or
 *   deploy with `salt: "none"` from `ctx.accounts.deployer`.
 * - The text of `setup` does not include the functions it calls: after editing one of those, bump `version`.
 *
 * **Example** (Deploy a token, expose a helper)
 *
 * ```ts
 * import { module } from "devnet"
 *
 * const tokens = module({
 *   name: "tokens",
 *   chains: ["l1"],
 *   setup: async (ctx) => ({ usdc: await ctx.deploy({ label: "USDC", artifact: Token }) }),
 *   expose: (ctx, data) => ({ supply: () => data.usdc.read.totalSupply() })
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const module = Internal.module

/**
 * Defines a reusable setup module, for a package or a shared config: a factory taking its options and chains.
 *
 * **Details**
 *
 * `options` is a Schema: options are decoded where the factory is called (bad options throw there), and their encoded
 * form is part of the cache key, with `identifier` and `version`. The factory's `ref` names the module in another
 * module's `dependsOn`.
 *
 * **Example** (Options decoded where the module is enabled)
 *
 * ```ts import.meta.vitest
 * import { Schema } from "effect"
 * import { defineModule } from "devnet"
 *
 * const token = defineModule({
 *   name: "token",
 *   identifier: "example/token",
 *   version: "1.0.0",
 *   options: Schema.Struct({ symbol: Schema.String }),
 *   setup: async (_ctx, options) => ({ symbol: options.symbol })
 * })
 *
 * token({ chains: ["l1"], symbol: "USDC" }).name // => "token"
 * token.ref.name // => "token"
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const defineModule = Internal.defineModule

/**
 * The context of a Promise `setup`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ModuleContext<Modules> = ContextTypes.ModuleContext<Modules>

/**
 * The context of `expose`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ExposeContext<Modules> = ContextTypes.ExposeContext<Modules>

/**
 * The outputs of the modules in a `dependsOn` list, by name, as the Promise handle has them.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Outputs<Deps extends ReadonlyArray<ModuleTypes.AnyModuleRef>> = ModuleTypes.OutputsOf<Deps>
