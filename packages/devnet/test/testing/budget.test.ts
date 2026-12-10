import { assert, describe, it } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Source from "devnet/effect/Source"
import { budgetOf, slotCost, workerBudget } from "devnet/internal/testing/budget"

const local = { forked: false }
const forked = { forked: true }

describe("worker budget", () => {
  it("fits slots to the cores left after the main process", () => {
    const table = [
      { chains: [local], cores: 11, reserve: 1, expected: 11 },
      { chains: [local, local], cores: 4, reserve: 1, expected: 3 },
      { chains: [local, forked], cores: 16, reserve: 1, expected: 12 },
      { chains: [local], cores: 1, reserve: 1, expected: 1 },
      { chains: [], cores: 8, reserve: 0, expected: 8 },
      { chains: [local, local, local, local], cores: 64, reserve: 2, expected: 41 }
    ]

    assert.deepStrictEqual(
      table.map(({ chains, cores, reserve }) => workerBudget({ chains, cores, reserve })),
      table.map((row) => row.expected)
    )
    assert.strictEqual(slotCost([local, forked]), 1.25)
  })

  it("reads chain costs from a declaration", () => {
    const devnet = Devnet.make("budget").add({
      l1: Chain.ethereum(),
      main: Chain.ethereum({ source: Source.fork({ url: "http://127.0.0.1:1" }) })
    })

    assert.strictEqual(budgetOf(devnet, { cores: 12, reserve: 1 }), 8)
  })
})
