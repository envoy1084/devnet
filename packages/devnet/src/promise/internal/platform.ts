/**
 * @since 0.0.1
 */
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Digest from "effect/crypto/Digest"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"

import * as Backend from "../../effect/Backend.ts"
import * as Binary from "../../effect/Binary.ts"
import * as Ports from "../../effect/Ports.ts"
import * as Sidecar from "../../effect/Sidecar.ts"

/**
 * Everything `createDevnet` provides a devnet with: Node's platform services, HTTP, the binary resolver, ports, the
 * process backend and sidecars. A devnet whose modules need more is started with `Devnet.layer` instead.
 *
 * @internal
 */
export const nodePlatform = Layer.provideMerge(
  Sidecar.layerProcess,
  Layer.provideMerge(
    Backend.layerProcess,
    Layer.provideMerge(
      Layer.mergeAll(Binary.layer, Ports.layer),
      Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer, Digest.layerWebCrypto)
    )
  )
)

/**
 * The services `createDevnet` provides.
 *
 * @since 0.0.1
 */
export type NodePlatform = Layer.Success<typeof nodePlatform>
