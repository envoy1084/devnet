import { assert, describe, it } from "@effect/vitest"
import * as Source from "devnet/effect/Source"
import * as Units from "devnet/effect/Units"
import * as Redacted from "effect/Redacted"
import { inspect } from "node:util"

const forkUrl = "https://alice:hunter22@eth-mainnet.g.alchemy.com/v2/KEY0123456789?apikey=SECRET42"

describe("Source", () => {
  it("fork keeps URLs and header values Redacted", () => {
    const source = Source.fork({
      url: [forkUrl, Redacted.make("https://backup.example.com/rpc")],
      blockNumber: BigInt(21_000_000),
      headers: { Authorization: "Bearer t0k3n" },
      timeout: Units.Millis(1000)
    })

    assert.isTrue(source.urls.every(Redacted.isRedacted))
    assert.strictEqual(Redacted.value(source.urls[0]!), forkUrl)
    assert.strictEqual(Redacted.value(source.headers["Authorization"]!), "Bearer t0k3n")
    assert.deepStrictEqual(source.options, { timeout: Units.Millis(1000) })
  })

  it("never prints a fork's credentials, path, query or header values", () => {
    const source = Source.fork({ url: forkUrl, headers: { Authorization: "Bearer t0k3n" } })

    for (const printed of [JSON.stringify(source), String(source), inspect(source)]) {
      for (const secret of ["alice", "hunter22", "KEY0123456789", "SECRET42", "t0k3n", "/v2/"]) {
        assert.notInclude(printed, secret)
      }
    }
    assert.deepStrictEqual(source.toJSON(), {
      _id: "Source",
      _tag: "Fork",
      urls: ["https://eth-mainnet.g.alchemy.com"],
      blockNumber: undefined,
      transactionHash: undefined,
      headers: ["Authorization"],
      state: undefined
    })
  })

  it("fork with a state path loads that state on top", () => {
    const source = Source.fork({ url: "http://127.0.0.1:1", state: "fixtures/base.json" })

    assert.strictEqual(source.state?._tag, "State")
    assert.strictEqual(source.state?.path, "fixtures/base.json")
    assert.strictEqual(source.state?.persist, "load")
  })

  it("state loads only unless told to persist", () => {
    assert.strictEqual(Source.state("s.json").persist, "load")
    assert.deepStrictEqual(Source.state("s.json", { persist: { interval: Units.Seconds(30) } }).persist, {
      interval: Units.Seconds(30)
    })
  })

  it("match handles every kind of source", () => {
    const kind = Source.match({
      onEmpty: () => "empty",
      onGenesis: () => "genesis",
      onState: () => "state",
      onFork: () => "fork"
    })

    assert.deepStrictEqual(
      [Source.empty(), Source.genesis({ json: {} }), Source.state("s.json"), Source.fork({ url: "http://x" })].map(
        kind
      ),
      ["empty", "genesis", "state", "fork"]
    )
    assert.isTrue(Source.isFork(Source.fork({ url: "http://x" })))
    assert.isFalse(Source.isFork(Source.empty()))
  })
})
