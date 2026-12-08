/**
 * @since 0.0.1
 */
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Layer from "effect/Layer"

import * as Devnet from "../../effect/Devnet.ts"
import { AttachedIsolation } from "../../effect/internal/attachedIsolation.ts"
import type { DevnetHandle } from "../../effect/internal/surface.ts"
import { open, type OpenOptions } from "./open.ts"
import { nodePlatform } from "./platform.ts"

/**
 * `attachDevnet` with the attached handle's isolation chosen: none (the default), or the owner's over a control
 * channel, as test-runner workers attach to their slot.
 *
 * @internal
 */
export const attachWithIsolation = <D extends Devnet.Devnet.Any>(
  devnet: D,
  manifest: Devnet.Manifest,
  options?: Omit<OpenOptions, "handleSignals"> & { readonly isolation?: AttachedIsolation | undefined }
): Promise<DevnetHandle<D>> =>
  open(
    devnet,
    Devnet.layerAttach(devnet, manifest).pipe(
      Layer.provide(NodeServices.layer),
      Layer.provide(Layer.succeed(AttachedIsolation, options?.isolation ?? { _tag: "None" }))
    ) as never,
    "attachDevnet",
    { ...options, handleSignals: false }
  )

/**
 * Uses a devnet another process started (`devnet up`, a test runner's global setup), from its manifest: nothing
 * starts, and stopping the handle only closes its clients. Signal handling stays with the process that owns the
 * devnet.
 *
 * **Example** (An app attaching to `devnet up`)
 *
 * ```ts
 * import { attachDevnet } from "devnet"
 * import { readFileSync } from "node:fs"
 * import config from "./devnet.config.ts"
 *
 * const manifest = JSON.parse(readFileSync(".devnet/manifest.json", "utf8"))
 * await using devnet = await attachDevnet(config, manifest)
 * console.log(await devnet.l1.client.getChainId())
 * ```
 *
 * **Gotchas**
 *
 * The manifest must come from the same declaration (`Devnet.fingerprint`): restart `devnet up` after changing it.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const attachDevnet = <D extends Devnet.Devnet.Any>(
  devnet: D,
  manifest: Devnet.Manifest,
  options?: Omit<OpenOptions, "handleSignals">
): Promise<DevnetHandle<D>> => attachWithIsolation(devnet, manifest, options)

/**
 * A private devnet for the same declaration as `manifest`, behind a Promise handle: new processes, new ports.
 *
 * @internal
 */
export const isolatedDevnet = <D extends Devnet.Devnet.Any>(
  devnet: D,
  manifest: Devnet.Manifest,
  options?: OpenOptions
): Promise<DevnetHandle<D>> =>
  open(
    devnet,
    Devnet.layerIsolated(devnet, manifest).pipe(Layer.provide(nodePlatform)) as never,
    "isolatedDevnet",
    options
  )
