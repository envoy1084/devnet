/**
 * The services a devnet needs from the machine it runs on, as layers: Node's processes, files and HTTP, the binary
 * resolver, ports, the process backend and sidecars, and Docker for declarations that run containers. They are what
 * `createDevnet` provides; with them, `Devnet.layer` needs nothing else.
 *
 * **Example** (A program on a devnet)
 *
 * ```ts
 * import { NodeRuntime } from "@effect/platform-node"
 * import { Chain, Devnet, Platform } from "devnet/effect"
 * import { Console, Effect, Layer } from "effect"
 *
 * class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}
 *
 * const program = Effect.gen(function*() {
 *   const l1 = yield* Devnet.chain(Local, "l1")
 *   yield* Console.log(l1.chainId)
 * })
 *
 * program.pipe(
 *   Effect.provide(Devnet.layer(Local).pipe(Layer.provide(Platform.layerFor(Local)))),
 *   NodeRuntime.runMain
 * )
 * ```
 *
 * @stability unstable
 * @since 0.0.1
 */
import type * as Layer from "effect/Layer"

import {
  dockerPlatform,
  needsDocker as needsDockerInternal,
  type NodePlatform,
  nodePlatform
} from "../promise/internal/platform.ts"
import type * as Devnet from "./Devnet.ts"
import type * as DevnetError from "./DevnetError.ts"
import type * as Docker from "./Docker.ts"

export type {
  /**
   * The services the Node platform layers provide.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  NodePlatform
}

/**
 * Node's platform for a devnet: processes, files, HTTP, the binary resolver, ports, the process backend and sidecars.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layerNode: Layer.Layer<NodePlatform> = nodePlatform

/**
 * `layerNode` with Docker: chains and sidecars that ask for containers run in them. Building it fails with
 * `DockerUnavailable` when no Docker Engine answers.
 *
 * @stability experimental
 * @category layers
 * @since 0.0.1
 */
export const layerNodeDocker: Layer.Layer<NodePlatform | Docker.Docker, DevnetError.DevnetError> = dockerPlatform

/**
 * Whether a declaration runs anything in Docker: a container chain, a stack, or Rundler from its image.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const needsDocker = (devnet: Devnet.Devnet.Any): boolean => needsDockerInternal(devnet)

/**
 * The platform `createDevnet` would give a declaration: `layerNodeDocker` when it needs Docker, `layerNode` otherwise.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
// Docker (experimental) appears in the type because a container declaration requires it; a declaration without
// containers never builds it.
// @effect-diagnostics-next-line apiStabilityLeak:off
export const layerFor = (
  devnet: Devnet.Devnet.Any
): Layer.Layer<NodePlatform | Docker.Docker, DevnetError.DevnetError> =>
  needsDockerInternal(devnet) ? layerNodeDocker : (layerNode as Layer.Layer<NodePlatform | Docker.Docker>)
