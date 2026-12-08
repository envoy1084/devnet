/**
 * Starting a chain whose engine is not anvil (the real Tempo node, Nitro) through the `Backend`, and preparing it.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as HttpClient from "effect/http/HttpClient"
import type * as Scope from "effect/Scope"
import { type Hex, keccak256, toHex } from "viem"

import * as Backend from "../../Backend.ts"
import * as Binary from "../../Binary.ts"
import * as DevnetError from "../../DevnetError.ts"
import * as Readiness from "../../Readiness.ts"
import { type Engine, engines, initNitro } from "./engines.ts"

/**
 * A started chain node, whatever its engine: what the chain handle and the manifest need.
 *
 * @internal
 */
export interface ChainNode {
  readonly chainId: number
  readonly rpcUrl: string
  readonly wsUrl: string
  readonly port: number
  /** The hardfork flag clients gate features on. */
  readonly hardfork: string
  readonly privateKeys: ReadonlyArray<Hex>
  readonly node: Backend.NodeHandle
  readonly version: { readonly text: string; readonly commit: string | undefined }
  /** Set for engines without `anvil_metadata`: a fresh id per start. */
  readonly instanceId: Hex | undefined
}

const unsupported = (chain: string, capability: string, engine: string) =>
  new DevnetError.DevnetError({
    module: "Chain",
    method: "start",
    chain,
    reason: new DevnetError.Unsupported({ capability, engine })
  })

/**
 * Starts an engine's node for a chain, waits until it answers (and, for the Tempo node, has mined a block), and
 * prepares it.
 *
 * @internal
 */
export const startEngine: (input: {
  readonly chain: string
  readonly chainId: number | undefined
  readonly port: number | undefined
  readonly ref: Backend.Ref
}) => Effect.Effect<ChainNode, DevnetError.DevnetError, Backend.Backend | HttpClient.HttpClient | Scope.Scope> = Effect
  .fnUntraced(function*(input) {
    const engine: Engine | undefined = Object.hasOwn(engines, input.ref.engine)
      ? engines[input.ref.engine as Engine["name"]]
      : undefined
    if (engine === undefined || input.ref.image === undefined) {
      return yield* unsupported(input.chain, "a chain", `engine ${input.ref.engine}`)
    }
    if (input.chainId !== undefined && input.chainId !== engine.chainId) {
      return yield* unsupported(input.chain, `chain id ${input.chainId}`, `${engine.name} (always ${engine.chainId})`)
    }
    const chainIdHex = `0x${engine.chainId.toString(16)}`
    const answers = Readiness.rpc({ expect: (result) => result === chainIdHex })
    const backend = yield* Backend.Backend
    const node = yield* backend.start({
      engine: engine.name,
      name: engine.name,
      chain: input.chain,
      binary: Binary.fromImage(engine.name, input.ref.image),
      args: input.ref.args ?? [],
      port: input.port === undefined ? { _tag: "Discover" } : { _tag: "Fixed", port: input.port },
      // The Tempo node answers before its first block; transactions sent then wait for it.
      readiness: engine.name === "tempo-node"
        ? Readiness.all(
          answers,
          Readiness.rpc({
            method: "eth_blockNumber",
            expect: (result) => typeof result === "string" && result !== "0x0"
          })
        )
        : answers,
      cost: 1,
      backend: input.ref
    })
    if (engine.name === "nitro" && input.ref.init !== false) yield* initNitro(input.chain, node.rpcUrl)
    return {
      chainId: engine.chainId,
      rpcUrl: node.rpcUrl,
      wsUrl: node.wsUrl,
      port: node.port,
      hardfork: engine.hardfork,
      privateKeys: engine.keys,
      node,
      version: { text: `${engine.name} ${input.ref.image.split("@")[0]}`, commit: undefined },
      instanceId: keccak256(toHex(`${input.chain}:${node.startedAt}:${Math.random()}`))
    }
  })
