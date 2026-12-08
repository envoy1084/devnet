import { assert, describe, layer } from "@effect/vitest"
import * as Backend from "devnet/effect/Backend"
import * as Chain from "devnet/effect/Chain"
import * as Container from "devnet/effect/Container"
import * as Devnet from "devnet/effect/Devnet"
import * as Docker from "devnet/effect/Docker"
import * as Tempo from "devnet/effect/Tempo"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { waitForTransactionReceipt } from "viem/actions"

import { liveServices } from "../processes.test-utils.ts"
import { dockerServices } from "./docker.test-utils.ts"

class RealTempo extends Devnet.make("real-tempo").add({
  first: Chain.tempo({ backend: Container.tempoNode() }),
  second: Chain.tempo({ backend: Container.tempoNode() })
}) {}

const services = Container.layerBackend.pipe(
  Layer.provide(Backend.layerProcess),
  Layer.provideMerge(Layer.merge(dockerServices, liveServices))
)

const containers = Effect.fnUntraced(function*() {
  const docker = yield* Docker.Docker
  return yield* docker.listContainers({ "devnet.source": "tempo-node" })
})

const fresh = "0x00000000000000000000000000000000000f4e55"

describe("the real Tempo node", () => {
  layer(services, { timeout: "180 seconds", excludeTestServices: true })((it) => {
    it.effect("runs two chains side by side with faucet funding, fees in a fee token and no cheats", () =>
      Effect.gen(function*() {
        yield* Effect.scoped(Effect.gen(function*() {
          const context = yield* Layer.build(Devnet.layer(RealTempo))
          const devnet = yield* Devnet.tag(RealTempo).pipe(Effect.provideContext(context))
          const first = devnet.first
          assert.strictEqual(yield* first.use((client) => client.getChainId()), 1337)
          assert.isTrue((yield* first.use((client) => client.getBlockNumber())) > 0n)
          assert.notStrictEqual(devnet.second.rpcUrl, first.rpcUrl)
          assert.strictEqual(yield* devnet.second.use((client) => client.getChainId()), 1337)
          assert.lengthOf(yield* containers(), 2)

          const funded = yield* Tempo.fundFeeToken(first, { to: fresh, amount: 1_000_000n })
          assert.isTrue(funded.balance >= 1_000_000n)

          // The first account pays the fee in the chain's fee token.
          const receipt = yield* first.use(async (client) =>
            waitForTransactionReceipt(client, {
              hash: await client.sendTransaction({ to: fresh }),
              pollingInterval: 50
            })
          )
          assert.strictEqual(receipt.status, "success")

          const exit = yield* Effect.exit(devnet.clock.advance("1 hour"))
          assert.isTrue(Exit.isFailure(exit))
          const reason = Exit.isFailure(exit)
            ? (exit.cause.reasons.find((failure) => failure._tag === "Fail") as
              | { readonly error: { readonly reason: { readonly _tag: string; readonly engine?: string } } }
              | undefined)?.error.reason
            : undefined
          assert.strictEqual(reason?._tag, "Unsupported")
          assert.strictEqual(reason?.engine, "tempo-node")
        }))
        assert.deepStrictEqual(yield* containers(), [])
      }))
  })
})
