import { assert, describe, it } from "@effect/vitest"
import * as Hardfork from "devnet/effect/Hardfork"
import * as Result from "effect/Result"
import * as SemVer from "effect/SemVer"

const table = Hardfork.tables.at(-1)!
const namespaces: ReadonlyArray<Hardfork.Namespace> = ["ethereum", "optimism", "base", "tempo", "monad"]

const resolved = (namespace: Hardfork.Namespace, input: string) =>
  Result.getOrThrow(Hardfork.resolve({ namespace, input, table }))

const failure = (namespace: Hardfork.Namespace, input: string) => {
  const result = Hardfork.resolve({ namespace, input, table })
  assert.isTrue(Result.isFailure(result), `${namespace}:${input} resolved`)
  return Result.isFailure(result) ? result.failure.message : ""
}

const version = (input: string) => Result.getOrThrow(SemVer.parse(input))

describe("Hardfork", () => {
  describe("resolve", () => {
    it("resolves every name of every namespace to a lowercase namespaced flag", () => {
      for (const namespace of namespaces) {
        for (const name of Hardfork.names(namespace, table)) {
          const fork = resolved(namespace, name)

          assert.strictEqual(fork.name, name)
          assert.strictEqual(fork.flag, `${namespace}:${name.toLowerCase()}`)
        }
      }
    })

    it("matches names in any letter case", () => {
      assert.strictEqual(resolved("tempo", "t1a").name, "T1A")
      assert.strictEqual(resolved("monad", "monadten").flag, "monad:monadten")
      assert.strictEqual(resolved("ethereum", "Prague").name, "prague")
    })

    it("maps Ethereum aliases to their hardforks", () => {
      assert.deepStrictEqual(
        ["merge", "shapella", "dencun", "pectra", "fusaka", "glamsterdam"].map((alias) =>
          resolved("ethereum", alias).name
        ),
        ["paris", "shanghai", "cancun", "prague", "osaka", "amsterdam"]
      )
      assert.strictEqual(resolved("ethereum", "pectra").requested, "pectra")
    })

    it("resolves mainnet per namespace", () => {
      assert.deepStrictEqual(namespaces.map((namespace) => resolved(namespace, "mainnet").name), [
        "bpo2",
        "karst",
        "denim",
        "T14",
        "MonadTen"
      ])
    })

    it("marks forks the main chain does not run yet as experimental", () => {
      assert.isTrue(resolved("ethereum", "amsterdam").experimental)
      assert.isTrue(resolved("optimism", "lagoon").experimental)
      assert.isFalse(resolved("base", "denim").experimental)
    })

    it("rejects latest, bogota and names of other families, pointing at mainnet", () => {
      assert.include(failure("ethereum", "latest"), `anvil rejects "latest"; use "mainnet" (bpo2 in anvil 1.10)`)
      assert.include(failure("ethereum", "bogota"), `"bogota" is not an ethereum hardfork`)
      assert.include(failure("optimism", "prague"), `use one of bedrock, regolith`)
      assert.include(failure("tempo", "karst"), `or "mainnet"`)
    })
  })

  describe("tableFor", () => {
    it("returns the exact table for its minor version and the newest table for newer versions", () => {
      const exact = Result.getOrThrow(Hardfork.tableFor(version("1.10.1")))
      const newer = Result.getOrThrow(Hardfork.tableFor(version("1.11.2")))

      assert.isTrue(exact.exact)
      assert.strictEqual(exact.table.anvil, "1.10")
      assert.isFalse(newer.exact)
      assert.strictEqual(newer.table, Hardfork.tables.at(-1))
    })

    it("rejects anvil older than 1.10 with the install hint", () => {
      const result = Hardfork.tableFor(version("1.9.0"))

      assert.isTrue(Result.isFailure(result))
      if (Result.isFailure(result)) {
        assert.strictEqual(result.failure.reason._tag, "VersionUnsupported")
        assert.include(result.failure.message, "foundryup --install v1.10.1")
      }
    })
  })
})
