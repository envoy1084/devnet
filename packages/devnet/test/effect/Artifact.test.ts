import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Path from "node:path"

import * as Artifact from "devnet/effect/Artifact"

import { counterAbi } from "../fixtures/contracts/counter.ts"

const artifacts = Path.join(import.meta.dirname, "..", "fixtures", "artifacts")

describe("Artifact", () => {
  it.effect("loads artifacts as effects, typed by a pinned ABI", () =>
    Effect.gen(function*() {
      const foundry = yield* Artifact.loadFoundry({
        out: Path.join(artifacts, "foundry"),
        contract: "Counter.sol:Counter"
      }, { abi: counterAbi })
      const hardhat = yield* Artifact.loadHardhat({
        artifacts: Path.join(artifacts, "hardhat"),
        contract: "Counter.sol:Counter"
      })

      assert.strictEqual(foundry.abi, counterAbi)
      assert.sameDeepMembers([...hardhat.abi], [...foundry.abi])
    }))

  it.effect("fails with ArtifactInvalid naming the contract", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(
        Artifact.loadFoundry({ out: Path.join(artifacts, "foundry"), contract: "Nope.sol:Nope" })
      )

      assert.deepInclude(error.reason, { _tag: "ArtifactInvalid", contract: "Nope.sol:Nope" })
    }))
})
