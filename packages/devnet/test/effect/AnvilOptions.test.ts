import { assert, describe, it } from "@effect/vitest"
import * as AnvilOptions from "devnet/effect/AnvilOptions"
import * as Units from "devnet/effect/Units"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"

// The `path` of the InvalidConfig a validation fails with, or undefined when it passes.
const rejected = (options: AnvilOptions.AnvilOptions) => {
  const result = AnvilOptions.validate(options)
  if (Result.isSuccess(result)) return undefined
  const reason = result.failure.reason
  return reason._tag === "InvalidConfig" ? reason.path : reason._tag
}

describe("AnvilOptions", () => {
  describe("validate", () => {
    it("accepts valid options unchanged", () => {
      const options: AnvilOptions.AnvilOptions = {
        server: { port: 0, threads: 1 },
        mining: { mode: "interval", blockTime: Units.Seconds(0.5) },
        state: { path: "state.json", interval: Units.Seconds(10) },
        network: "tempo",
        tempo: { epochLength: 100, consensusSeed: Redacted.make(`0x${"ab".repeat(32)}` as `0x${string}`) }
      }

      assert.deepStrictEqual(AnvilOptions.validate(options), Result.succeed(options))
    })

    it("rejects values anvil cannot parse", () => {
      assert.strictEqual(rejected({ server: { port: 70_000 } }), "anvil.server.port")
      assert.strictEqual(rejected({ server: { threads: 1.5 } }), "anvil.server.threads")
      assert.strictEqual(rejected({ state: { path: "s.json", interval: Units.Seconds(1.5) } }), "anvil.state.interval")
      assert.strictEqual(rejected({ logging: { verbosity: 6 as 5 } }), "anvil.logging.verbosity")
      assert.strictEqual(rejected({ evm: { codeSizeLimit: 24.5 } }), "anvil.evm.codeSizeLimit")
      assert.strictEqual(
        rejected({ network: "tempo", tempo: { consensusSeed: "0x1234" } }),
        "anvil.tempo.consensusSeed"
      )
      assert.strictEqual(rejected({ network: "tempo", tempo: { epochLength: 0 } }), "anvil.tempo.epochLength")
    })

    it("rejects options of another network", () => {
      assert.strictEqual(rejected({ tempo: { epochLength: 10 } }), "anvil.tempo")
      assert.strictEqual(
        rejected({ network: "optimism", base: { activationAdmin: "0x0000000000000000000000000000000000000001" } }),
        "anvil.base.activationAdmin"
      )
    })

    it("rejects combinations anvil rejects", () => {
      assert.strictEqual(rejected({ chain: { genesis: "g.json" }, state: { load: "s.json" } }), "anvil.chain.genesis")
      assert.strictEqual(
        rejected({ chain: { genesis: "g.json" }, state: { preserveHistorical: true } }),
        "anvil.chain.genesis"
      )
      assert.strictEqual(rejected({ chain: { hardfork: "latest" } }), "anvil.chain.hardfork")
      assert.strictEqual(rejected({ chain: { hardfork: "ethereum:latest" } }), "anvil.chain.hardfork")
    })

    it("rejects settings that would hide the bound port", () => {
      assert.strictEqual(rejected({ env: { ANVIL_IP_ADDR: "0.0.0.0" } }), "anvil.env.ANVIL_IP_ADDR")
      assert.strictEqual(rejected({ logging: { quiet: true } }), "anvil.logging.quiet")
      assert.strictEqual(rejected({ logging: { format: "json" } }), "anvil.logging.format")
      assert.isUndefined(rejected({ server: { port: 8545 }, logging: { quiet: true } }))
      assert.strictEqual(
        rejected({ server: { port: 8545 }, logging: { format: "json", color: "never" } }),
        "anvil.logging.color"
      )
    })
  })
})
