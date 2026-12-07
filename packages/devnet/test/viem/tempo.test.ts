import { assert, describe, it } from "@effect/vitest"
import * as Family from "devnet/effect/Family"
import { use } from "devnet/effect/internal/chainUse"
import { createDevnetClient, devnetTransport, localChain, makeTransportHandle } from "devnet/viem"
import * as Effect from "effect/Effect"
import { tempoLocalnet } from "viem/tempo/chains"

import { anvilServices, startAnvil } from "../anvil.test-utils.ts"

const tempoClient = Effect.gen(function*() {
  const anvil = yield* startAnvil({ chain: "t", family: Family.tempo, hardfork: "T13" })
  return createDevnetClient({
    chain: localChain(tempoLocalnet, { id: anvil.chainId, rpcUrl: anvil.rpcUrl }),
    transport: devnetTransport(
      makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "t", chainId: anvil.chainId, family: "tempo" })
    ),
    family: "tempo"
  })
})

describe("client.devnet.tempo", () => {
  it.live("reads the development consensus of a Tempo node", () =>
    Effect.gen(function*() {
      const client = yield* tempoClient
      const latest = yield* use(client, (c) => c.devnet.tempo.getLatest())
      const identity = yield* use(client, (c) => c.devnet.tempo.consensusIdentity())
      const rotated = yield* use(client, (c) => c.devnet.tempo.rotateConsensusIdentity())
      const info = yield* use(client, (c) => c.devnet.nodeInfo())

      assert.deepStrictEqual(latest, { finalized: null, notarized: null })
      assert.strictEqual(identity.quorum, 1)
      assert.notStrictEqual(rotated.identity, identity.identity)
      assert.isAbove(rotated.fromEpoch, identity.fromEpoch)
      assert.strictEqual(info.network, "tempo")
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))
})
