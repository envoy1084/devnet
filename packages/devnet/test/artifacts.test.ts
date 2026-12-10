import { assert, describe, it } from "@effect/vitest"
import { loadFoundryArtifact, loadHardhatArtifact } from "devnet/artifacts"
import { ArtifactInvalidError, isLinked } from "devnet/viem"
import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import * as Path from "node:path"

import { counterAbi, counterBytecode } from "./fixtures/contracts/counter.ts"

const artifacts = Path.join(import.meta.dirname, "fixtures", "artifacts")
const out = Path.join(artifacts, "foundry")
const hardhat = Path.join(artifacts, "hardhat")

const failure = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => error)

describe("devnet/artifacts", () => {
  it("loads the same contract from Foundry's and Hardhat's artifacts", async () => {
    const foundry = await loadFoundryArtifact({ out, contract: "Counter.sol:Counter" })
    const fromHardhat = await loadHardhatArtifact({ artifacts: hardhat, contract: "Counter.sol:Counter" })
    const byPath = await loadFoundryArtifact(Path.join(out, "Counter.sol", "Counter.json"))

    assert.sameDeepMembers([...foundry.abi], [...fromHardhat.abi])
    assert.strictEqual(foundry.bytecode, counterBytecode)
    assert.strictEqual(foundry.contractName, "Counter")
    assert.strictEqual(fromHardhat.contractName, "Counter")
    assert.strictEqual(fromHardhat.sourceName, "contracts/Counter.sol")
    assert.isDefined(fromHardhat.deployedBytecode)
    assert.strictEqual(byPath.bytecode, foundry.bytecode)
  })

  it("keeps link and immutable references from both formats", async () => {
    const linked = await Promise.all([
      loadFoundryArtifact({ out, contract: "Linked.sol:UsesLib" }),
      loadHardhatArtifact({ artifacts: hardhat, contract: "Linked.sol:UsesLib" })
    ])
    const immutable = await loadHardhatArtifact({ artifacts: hardhat, contract: "Immutable.sol:Immutable" })

    assert.deepStrictEqual(
      linked.map((artifact) => [
        isLinked(artifact.bytecode),
        Object.values(artifact.linkReferences!).flatMap((byName) => Object.keys(byName))
      ]),
      [[false, ["MathLib"]], [false, ["MathLib"]]]
    )
    assert.lengthOf(Object.keys(immutable.immutableReferences ?? {}), 1)
  })

  it("checks a pinned ABI and lists what drifted", async () => {
    const pinned = await loadFoundryArtifact({ out, contract: "Counter.sol:Counter" }, { abi: counterAbi })
    const drifted = await failure(
      loadFoundryArtifact({ out, contract: "Counter.sol:Counter" }, {
        abi: [...counterAbi.filter((item) => item.type !== "event"), {
          type: "function",
          name: "reset",
          inputs: [],
          outputs: [],
          stateMutability: "nonpayable"
        }]
      })
    )

    assert.strictEqual(pinned.abi, counterAbi)
    assert.instanceOf(drifted, ArtifactInvalidError)
    assert.include((drifted as ArtifactInvalidError).issue, "+event Incremented(address,uint256)")
    assert.include((drifted as ArtifactInvalidError).issue, "-function reset()")
  })

  it("asks which compiler's artifact when forge wrote one per version", async () => {
    const directory = await fs.mkdtemp(Path.join(tmpdir(), "devnet-artifacts-"))
    try {
      await fs.mkdir(Path.join(directory, "Counter.sol"))
      for (const version of ["0.8.29", "0.8.30"]) {
        await fs.copyFile(
          Path.join(out, "Counter.sol", "Counter.json"),
          Path.join(directory, "Counter.sol", `Counter.${version}.json`)
        )
      }
      const ambiguous = await failure(loadFoundryArtifact({ out: directory, contract: "Counter.sol:Counter" }))
      const picked = await loadFoundryArtifact({ out: directory, contract: "Counter.sol:Counter", solc: "0.8.30" })

      assert.include(String((ambiguous as ArtifactInvalidError).issue), "pass solc")
      assert.strictEqual(picked.contractName, "Counter")
    } finally {
      await fs.rm(directory, { recursive: true, force: true })
    }
  })

  it("names a missing artifact", async () => {
    const missing = await failure(loadHardhatArtifact({ artifacts: hardhat, contract: "Nope.sol:Nope" }))

    assert.instanceOf(missing, ArtifactInvalidError)
    assert.include((missing as ArtifactInvalidError).message, "does not exist")
  })
})
