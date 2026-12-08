import { assert, describe, layer } from "@effect/vitest"
import * as Backend from "devnet/effect/Backend"
import * as Chain from "devnet/effect/Chain"
import * as Container from "devnet/effect/Container"
import * as Devnet from "devnet/effect/Devnet"
import * as Docker from "devnet/effect/Docker"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { type Hex, parseAbi, parseEther } from "viem"
import { privateKeyToAddress } from "viem/accounts"
import { waitForTransactionReceipt } from "viem/actions"

import { liveServices } from "../processes.test-utils.ts"
import { dockerServices } from "./docker.test-utils.ts"

class Arbitrum extends Devnet.make("nitro").add({ arb: Chain.custom({ backend: Container.nitroDevnode() }) }) {}

const services = Container.layerBackend.pipe(
  Layer.provide(Backend.layerProcess),
  Layer.provideMerge(Layer.merge(dockerServices, liveServices))
)

const devKey: Hex = "0xb6b15c8cb491557369f3c7d2c287b053eb229daa9c22138887752191c9520659"
// Returns 42 from every call: PUSH1 42, PUSH1 0, MSTORE, PUSH1 32, PUSH1 0, RETURN, behind a copying constructor.
const answer: Hex = "0x600a600c600039600a6000f3602a60005260206000f3"

describe("Nitro dev node", () => {
  layer(services, { timeout: "180 seconds", excludeTestServices: true })((it) => {
    it.effect("runs an Arbitrum chain owned by the dev key, without anvil cheats", () =>
      Effect.gen(function*() {
        yield* Effect.scoped(Effect.gen(function*() {
          const context = yield* Layer.build(Devnet.layer(Arbitrum))
          const arb = yield* Devnet.chain(Arbitrum, "arb").pipe(Effect.provideContext(context))
          const devAddress = privateKeyToAddress(devKey)
          assert.strictEqual(yield* arb.use((client) => client.getChainId()), 412346)
          assert.strictEqual(arb.accounts[0]?.address, devAddress)
          assert.isTrue((yield* arb.use((client) => client.getBalance({ address: devAddress }))) > parseEther("100"))

          const owners = yield* arb.use((client) =>
            client.readContract({
              address: "0x000000000000000000000000000000000000006b",
              abi: parseAbi(["function getAllChainOwners() view returns (address[])"]),
              functionName: "getAllChainOwners"
            })
          )
          assert.include(owners, devAddress)

          const deployed = yield* arb.use(async (client) =>
            waitForTransactionReceipt(client, {
              hash: await client.sendTransaction({ data: answer }),
              pollingInterval: 50
            })
          )
          const result = yield* arb.use((client) => client.call({ to: deployed.contractAddress! }))
          assert.strictEqual(BigInt(result.data!), 42n)

          const exit = yield* Effect.exit(arb.setBalance({ address: devAddress, value: 1n }))
          const reason = Exit.isFailure(exit)
            ? (exit.cause.reasons.find((failure) => failure._tag === "Fail") as
              | { readonly error: { readonly reason: { readonly _tag: string; readonly engine?: string } } }
              | undefined)?.error.reason
            : undefined
          assert.strictEqual(reason?._tag, "Unsupported")
          assert.strictEqual(reason?.engine, "nitro")
        }))
        const docker = yield* Docker.Docker
        assert.deepStrictEqual(yield* docker.listContainers({ "devnet.source": "nitro" }), [])
      }))
  })
})
