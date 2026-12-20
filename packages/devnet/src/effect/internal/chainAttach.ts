/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import type { Hex } from "viem"

import type { Status } from "../Chain.ts"
import * as DevnetError from "../DevnetError.ts"
import type { ChainConfig } from "./chainConfig.ts"
import { makeHandle, makeViemSide, type RunningChain } from "./chainHandle.ts"
import { use } from "./chainUse.ts"
import type { Manifest } from "./manifest.ts"

const attached: Status = { _tag: "Attached" }

/**
 * Attaches to a chain another process runs, from its manifest entry, in the current scope.
 *
 * **Details**
 *
 * Nothing is started. One `anvil_metadata` call checks that the node at the manifest's URL is the one the manifest
 * describes: a port can be reused by another worker's node after a restart, and attaching to it would silently mix
 * two devnets. The handle's status is `Attached`, it has no logs, and `restart` fails with `Unsupported`.
 *
 * @internal
 */
export const attachChain = Effect.fnUntraced(function*(params: {
  readonly devnet: string
  readonly name: string
  readonly declaration: ChainConfig
  readonly entry: Manifest["chains"][string]
  readonly anvil: Manifest["anvil"]
  readonly parentChainId: number | undefined
  readonly isParent: boolean
}) {
  const { entry, name } = params
  const side = yield* makeViemSide({
    devnet: params.devnet,
    name,
    declaration: params.declaration,
    rpcUrl: entry.rpcUrl,
    wsUrl: entry.wsUrl,
    chainId: entry.chainId,
    parentChainId: params.parentChainId,
    isParent: params.isParent,
    privateKeys: entry.accounts.map((account) => account.privateKey as Hex),
    hardfork: entry.hardfork
  })
  yield* Effect.addFinalizer(() => Effect.sync(() => side.transport.close()))

  const readinessFailed = (description: string, cause?: unknown) =>
    new DevnetError.DevnetError({
      module: "Devnet",
      method: "layerAttach",
      chain: name,
      reason: new DevnetError.ReadinessFailed({ process: "anvil", check: "instanceId", description, cause })
    })
  const metadata = yield* use(side.client, (client) => client.devnet.metadata(), "metadata").pipe(
    Effect.mapError((error) => readinessFailed(`the node at ${entry.rpcUrl} is not reachable`, error))
  )
  if (metadata.instanceId !== entry.instanceId) {
    return yield* readinessFailed(
      `the node at ${entry.rpcUrl} is not the one the manifest describes: it was restarted, or its port reused`
    )
  }

  const handle = makeHandle(side, {
    devnet: params.devnet,
    name,
    family: params.declaration.family,
    hardfork: entry.hardfork,
    parent: entry.parent,
    rpcUrl: entry.rpcUrl,
    wsUrl: entry.wsUrl,
    logs: Stream.empty,
    status: Effect.succeed(attached),
    statusChanges: Stream.make(attached),
    restart: Effect.fail(
      new DevnetError.DevnetError({
        module: "Chain",
        method: "restart",
        chain: name,
        reason: new DevnetError.Unsupported({ capability: "restart", engine: "an attached devnet" })
      })
    ),
    timestampInterval: params.declaration.timestampInterval
  })
  return {
    handle,
    instanceId: Effect.succeed(entry.instanceId as Hex),
    node: Effect.die(new Error(`devnet: chain "${name}" is attached; its node belongs to another process`)),
    privateKeys: entry.accounts.map((account) => account.privateKey as Hex),
    anvil: { version: params.anvil.version, commit: params.anvil.commit }
  } satisfies RunningChain
})
