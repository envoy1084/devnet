/**
 * Starting a devnet behind Promises.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Layer from "effect/Layer"

import * as Devnet from "../effect/Devnet.ts"
import type * as Docker from "../effect/Docker.ts"
import type * as Surface from "../effect/internal/surface.ts"
import type { DevnetTypeError } from "../effect/internal/typeError.ts"
import { open, type OpenOptions } from "./internal/open.ts"
import { dockerPlatform, needsDocker, type NodePlatform, nodePlatform } from "./internal/platform.ts"

/**
 * The handle of a running devnet: its chains at the top level (`devnet.op`) and in `chains`, its accounts, logs,
 * manifest, status, `restart` and `stop`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DevnetHandle<D> = Surface.DevnetHandle<D>

/**
 * The options of `createDevnet`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CreateDevnetOptions extends OpenOptions {}

// Docker too: `createDevnet` starts a devnet that needs it (`needsDocker`) on the Docker platform.
type Provided = NodePlatform | Docker.Docker

/**
 * Rejects, at the declaration, a devnet whose modules need services `createDevnet` cannot provide.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
// Naming Docker (experimental) is how this unstable check accepts its devnets; it exposes no Docker API to callers.
// @effect-diagnostics-next-line apiStabilityLeak:off
export type NoRequirements<D> = [Exclude<Devnet.Requirements<D>, Provided>] extends [never] ? unknown
  : DevnetTypeError<
    "devnet: this devnet's modules need services createDevnet cannot provide; start it with Devnet.layer from devnet/effect"
  >

/**
 * Starts a devnet and returns its handle once every chain and module is ready.
 *
 * **Details**
 *
 * Chains are members of the handle (`devnet.op`) and of `devnet.chains`, each with a real viem client. A startup
 * failure rejects from this call with a `DevnetError` and leaves no process running; aborting `signal` rejects with
 * `signal.reason`, the same way. `stop()` (or leaving an `await using` block) stops every process; SIGINT and SIGTERM
 * do too, then end the process, unless `handleSignals` is `false`. The Effect counterpart is `Devnet.layer` in
 * `devnet/effect`.
 *
 * **Gotchas**
 *
 * `signal` cancels startup only, not the devnet's lifetime: to stop on abort, call `devnet.stop()` from the signal's
 * `abort` listener.
 *
 * **Example** (A devnet for one test)
 *
 * ```ts
 * import { createDevnet, defineDevnet, ethereum } from "devnet"
 *
 * await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
 * await devnet.l1.setBalance({ address: "0x…", value: 10n ** 18n })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const createDevnet = <D extends Devnet.Devnet.Any>(
  devnet: D & NoRequirements<D>,
  options?: CreateDevnetOptions
): Promise<DevnetHandle<D>> =>
  // `NoRequirements` checked that the platform covers what the layer needs; Docker only when the devnet uses it.
  open(
    devnet as D,
    Devnet.layer(devnet as D).pipe(Layer.provide(needsDocker(devnet) ? dockerPlatform : nodePlatform)) as never,
    "createDevnet",
    options
  )
