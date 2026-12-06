import { assert, describe, it } from "@effect/vitest"
import { anvilFlags } from "devnet/effect/internal/anvilFlags"

describe("anvilFlags", () => {
  it("has every option of anvil 1.10.1: 77 visible and 3 hidden deprecated", () => {
    const hidden = anvilFlags.flags.filter((entry) => entry.hidden)

    assert.strictEqual(anvilFlags.flags.length, 80)
    assert.deepStrictEqual(hidden.map((entry) => entry.flag), ["--optimism", "--tempo", "--monad"])
    assert.isTrue(hidden.every((entry) => entry.deprecated && entry.heading === undefined))
  })

  it("names every flag, short form and alias once", () => {
    const names = anvilFlags.flags.flatMap((entry) => [
      entry.flag,
      ...entry.aliases,
      ...entry.hiddenAliases,
      ...(entry.short === undefined ? [] : [entry.short])
    ])

    assert.strictEqual(new Set(names).size, names.length)
  })

  it("only names flags of the table in requires and conflicts", () => {
    const flags = new Set(anvilFlags.flags.map((entry) => entry.flag))

    for (const entry of anvilFlags.flags) {
      for (const other of [...entry.requires, ...entry.conflicts]) {
        assert.isTrue(flags.has(other), `${entry.flag} → ${other}`)
      }
    }
  })
})
