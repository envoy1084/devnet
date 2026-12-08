/**
 * @since 0.0.1
 */
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Digest from "effect/crypto/Digest"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import type * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"

import * as Backend from "../../effect/Backend.ts"
import * as Binary from "../../effect/Binary.ts"
import * as Container from "../../effect/Container.ts"
import type * as Devnet from "../../effect/Devnet.ts"
import type * as DevnetError from "../../effect/DevnetError.ts"
import * as Docker from "../../effect/Docker.ts"
import * as Ports from "../../effect/Ports.ts"
import * as Sidecar from "../../effect/Sidecar.ts"

const base = Layer.provideMerge(
  Layer.mergeAll(Binary.layer, Ports.layer),
  Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer, Digest.layerWebCrypto)
)

/**
 * Everything `createDevnet` provides a devnet with: Node's platform services, HTTP, the binary resolver, ports, the
 * process backend and sidecars. A devnet whose modules need more is started with `Devnet.layer` instead.
 *
 * @internal
 */
export const nodePlatform: Layer.Layer<NodePlatform> = Layer.provideMerge(
  Sidecar.layerProcess,
  Layer.provideMerge(Backend.layerProcess, base)
)

/**
 * `nodePlatform` with Docker: the Engine client, chains and sidecars that ask for containers run in them. Building
 * it fails when no Docker Engine answers.
 *
 * @internal
 */
export const dockerPlatform: Layer.Layer<NodePlatform | Docker.Docker, DevnetError.DevnetError> = Layer.provideMerge(
  Container.layerSidecar().pipe(Layer.provide(Sidecar.layerProcess)),
  Layer.provideMerge(
    Container.layerBackend.pipe(Layer.provide(Backend.layerProcess)),
    Layer.provideMerge(Docker.layer(), base)
  )
)

/**
 * Whether a declaration needs Docker: a chain on a container backend, a stack, or Rundler from its image.
 *
 * @internal
 */
export const needsDocker = (devnet: Devnet.Devnet.Any): boolean => {
  const chains = Object.values(
    devnet.chains as Readonly<Record<string, { readonly backend?: { readonly kind: string } }>>
  )
  if (chains.some((chain) => chain.backend?.kind === "container")) return true
  return devnet.modules.some((module) => {
    if (module.identifier.startsWith("stack/")) return true
    // Setup modules have no options.
    const options = module.options as
      | { readonly bundler?: { readonly options?: { readonly runtime?: string } } }
      | undefined
    const bundler = options?.bundler
    return bundler?.options?.runtime === "docker"
  })
}

/**
 * The services `createDevnet` provides.
 *
 * @since 0.0.1
 */
export type NodePlatform =
  | Sidecar.Sidecar
  | Backend.Backend
  | Binary.Binary
  | Ports.Ports
  | NodeServices.NodeServices
  | HttpClient.HttpClient
  | Digest.Digest
