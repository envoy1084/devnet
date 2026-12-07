/**
 * @since 0.0.1
 */
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Layer from "effect/Layer"

import * as Devnet from "../../effect/Devnet.ts"
import type { DevnetHandle } from "../../effect/internal/surface.ts"
import { open, type OpenOptions } from "./open.ts"
import { nodePlatform } from "./platform.ts"

/**
 * A Promise handle on a devnet another process started, from its manifest: nothing starts, and stopping the handle
 * only closes its clients. Signal handling stays with the process that owns the devnet.
 *
 * @internal
 */
export const attachDevnet = <D extends Devnet.Devnet.Any>(
  devnet: D,
  manifest: Devnet.Manifest,
  options?: Omit<OpenOptions, "handleSignals">
): Promise<DevnetHandle<D>> =>
  open(
    devnet,
    Devnet.layerAttach(devnet, manifest).pipe(Layer.provide(NodeServices.layer)) as never,
    "attachDevnet",
    { ...options, handleSignals: false }
  )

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
