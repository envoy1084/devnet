/**
 * Starting a declaration from the CLI: the platform `createDevnet` uses (with Docker when the declaration needs it),
 * the devnet built into the caller's scope, and its Effect handle.
 *
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import * as Devnet from "../../effect/Devnet.ts"
import { dockerPlatform, needsDocker, nodePlatform } from "../../promise/internal/platform.ts"

/**
 * Starts `declaration` in the current scope and returns its handle; everything stops when the scope closes.
 *
 * @internal
 */
export const startDeclaration = Effect.fnUntraced(function*<D extends Devnet.Devnet.Any>(declaration: D) {
  const platform = needsDocker(declaration) ? dockerPlatform : nodePlatform
  // The declaration's own requirements beyond the platform are its modules' business, as in `createDevnet`.
  const layer = Layer.provide(Devnet.layer(declaration), platform) as unknown as Layer.Layer<never>
  const context = yield* Layer.build(layer)
  return Context.get(context as Context.Context<never>, Devnet.tag(declaration) as never) as Devnet.Handle<D>
})
