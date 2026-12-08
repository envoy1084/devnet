import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { superchain } from "devnet/modules/relayer"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { parseAbi } from "viem"

import { anvilServices } from "../anvil.test-utils.ts"

const op = superchain({ l2: [901, 902] })

class Super extends Devnet.make("superchain").add({
  l1: Chain.ethereum(op.l1),
  op: Chain.opStack({ parent: "l1", ...op.l2[901] }),
  op2: Chain.opStack({ parent: "l1", ...op.l2[902] })
}) {}

const versionAbi = parseAbi(["function version() view returns (string)"])

describe("superchain", () => {
  layer(Layer.provideMerge(Devnet.layer(Super), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("starts the L1 and L2s from the bundled genesis, wired to each other", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(Super)
          assert.deepStrictEqual(
            yield* Effect.all([devnet.l1, devnet.op, devnet.op2].map((chain) => chain.use((c) => c.getChainId()))),
            [900, 901, 902]
          )
          const contracts = op.l2[901].l1Contracts
          assert.strictEqual(
            yield* devnet.l1.use((c) =>
              c.readContract({ address: contracts.portal, abi: versionAbi, functionName: "version" })
            ),
            "6.1.0"
          )
          const other = yield* devnet.op.use((c) =>
            c.readContract({
              address: "0x4200000000000000000000000000000000000007",
              abi: parseAbi(["function otherMessenger() view returns (address)"]),
              functionName: "otherMessenger"
            })
          )
          assert.strictEqual(other.toLowerCase(), contracts.l1CrossDomainMessenger.toLowerCase())
          const portals = devnet.op.chain.contracts?.["portal"] as
            | Readonly<Record<number, { readonly address: string }>>
            | undefined
          assert.strictEqual(portals?.[900]?.address, contracts.portal)
          assert.notStrictEqual(op.l2[902].l1Contracts.portal, contracts.portal)
          const inbox = yield* devnet.op2.use((c) =>
            c.readContract({
              address: "0x4200000000000000000000000000000000000022",
              abi: versionAbi,
              functionName: "version"
            })
          )
          assert.isString(inbox)
        }))
    }
  )
})
