import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { type Hex, keccak256 } from "viem"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as safeData from "devnet/modules/internal/safe/data/deployments"
import { safe } from "devnet/modules/safe"

import { anvilServices } from "../anvil.test-utils.ts"

// Neither deployer factory on the chain, and no other module: Safe needs nothing else.
class Local extends Devnet.make("safe").add({
  l1: Chain.ethereum({ anvil: { evm: { disableCreate2Deployer: true } } })
}).enable(safe({ chains: ["l1"], versions: ["1.3.0", "1.4.1"] })) {}

describe("safe", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("deploys both versions with the code mainnet has at their addresses", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const entries = Object.values(safeData)

          const hashes = yield* Effect.forEach(entries, (entry) =>
            Effect.map(
              l1.use((client) => client.getCode({ address: entry.address as Hex })),
              (code) => (code === undefined ? undefined : keccak256(code))
            ))

          assert.strictEqual(entries.length, 16)
          assert.deepStrictEqual(hashes, entries.map((entry) => entry.codeHash))
          assert.strictEqual(l1.safe["1.3.0"].singleton.address, "0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552")
          assert.strictEqual(l1.safe["1.4.1"].l2Singleton.address, "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762")
        }))

      it.effect("runs the singletons' constructors, which lock them with a threshold of 1", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const contracts = l1.safe

          const read = yield* l1.use(() =>
            Promise.all([
              contracts["1.3.0"].singleton.read.VERSION(),
              contracts["1.3.0"].singleton.read.getThreshold(),
              contracts["1.4.1"].singleton.read.VERSION(),
              contracts["1.4.1"].l2Singleton.read.getThreshold()
            ])
          )

          assert.deepStrictEqual(read, ["1.3.0", BigInt(1), "1.4.1", BigInt(1)])
        }))
    }
  )
})
