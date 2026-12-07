import { assert, describe, it } from "@effect/vitest"
import { canonicalAccounts, slim, topLevelValues } from "devnet/effect/internal/slimState"

const encoder = new TextEncoder()
const decoder = new TextDecoder()

describe("slimState", () => {
  it("skips values whose strings contain braces, brackets and escaped quotes", () => {
    const json = `{"blocks":[{"x":"}]\\"{["}],"block":{"number":"0x1","timestamp":"0x2"},"n":12,"accounts":{}}`
    const values = topLevelValues(encoder.encode(json), new Set(["block", "accounts", "n"]))

    assert.deepStrictEqual([...values.keys()], ["block", "n", "accounts"])
    assert.strictEqual(decoder.decode(values.get("block")), `{"number":"0x1","timestamp":"0x2"}`)
    assert.strictEqual(decoder.decode(values.get("n")), "12")
  })

  it("sorts and lower-cases addresses and storage slots", () => {
    const accounts = canonicalAccounts({
      "0xBB": { nonce: 0, storage: { "0x02": "0xAA", "0x01": "0xBB" } },
      "0xaa": { nonce: 1 }
    })

    assert.deepStrictEqual(Object.keys(accounts), ["0xaa", "0xbb"])
    assert.deepStrictEqual(accounts["0xbb"]!.storage, { "0x01": "0xbb", "0x02": "0xaa" })
  })

  it("drops a history far larger than the accounts without decoding it", () => {
    const head = encoder.encode(
      `{"block":{"number":"0x5","timestamp":"0x10"},"accounts":{"0x01":{"nonce":0}},"blocks":["`
    )
    const tail = encoder.encode(`"],"transactions":[],"historical_states":null}`)
    const filler = 100 * 1024 * 1024
    const full = new Uint8Array(head.length + filler + tail.length)
    full.set(head)
    full.fill(0x61, head.length, head.length + filler)
    full.set(tail, head.length + filler)

    const result = slim(full)

    assert.strictEqual(result.accounts, 1)
    assert.strictEqual(result.block.number, "0x5")
    assert.isBelow(result.json.length, 300)
  })
})
