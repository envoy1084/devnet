import { assert, describe, it } from "@effect/vitest"
import { loadFoundryArtifact, loadHardhatArtifact } from "devnet/artifacts"
import { isLinked, type Libraries, linkBytecode, UnlinkedBytecodeError } from "devnet/viem"
import * as Path from "node:path"

const artifacts = Path.join(import.meta.dirname, "..", "fixtures", "artifacts")
const library = "0x00000000000000000000000000000000000000aa"

const thrown = (f: () => unknown) => {
  try {
    return f()
  } catch (error) {
    return error
  }
}

describe("linkBytecode", () => {
  it("links Foundry's and Hardhat's references by file and name, or by bare name", async () => {
    const foundry = await loadFoundryArtifact({ out: Path.join(artifacts, "foundry"), contract: "Linked.sol:UsesLib" })
    const hardhat = await loadHardhatArtifact({
      artifacts: Path.join(artifacts, "hardhat"),
      contract: "Linked.sol:UsesLib"
    })

    for (const artifact of [foundry, hardhat]) {
      const variants: ReadonlyArray<Libraries> = [{ "Linked.sol:MathLib": library }, { MathLib: library }]
      for (const libraries of variants) {
        const linked = linkBytecode(artifact.bytecode, artifact.linkReferences, libraries)
        assert.isTrue(isLinked(linked))
        assert.include(linked, library.slice(2))
        assert.strictEqual(linked.length, artifact.bytecode.length)
      }
    }
  })

  it("names every library left unlinked, and a bare name two libraries share", () => {
    const bytecode = `0x73__$${"ab".repeat(17)}$__73__$${"cd".repeat(17)}$__` as const
    const references = {
      "a/One.sol": { MathLib: [{ start: 1, length: 20 }] },
      "b/Two.sol": { MathLib: [{ start: 22, length: 20 }] }
    }
    const missing = thrown(() => linkBytecode(bytecode, references, {}))
    const ambiguous = thrown(() => linkBytecode(bytecode, references, { MathLib: library }))
    const linked = linkBytecode(bytecode, references, { "One.sol:MathLib": library, "Two.sol:MathLib": library })

    assert.instanceOf(missing, UnlinkedBytecodeError)
    assert.deepStrictEqual((missing as UnlinkedBytecodeError).missing, ["a/One.sol:MathLib", "b/Two.sol:MathLib"])
    assert.deepStrictEqual((ambiguous as UnlinkedBytecodeError).ambiguous, ["MathLib", "MathLib"])
    assert.isTrue(isLinked(linked))
  })
})
