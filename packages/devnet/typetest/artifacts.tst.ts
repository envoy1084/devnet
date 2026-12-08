import { loadFoundryArtifact, loadHardhatArtifact } from "devnet/artifacts"
import * as Artifact from "devnet/effect/Artifact"
import type * as DevnetError from "devnet/effect/DevnetError"
import type { Artifact as ViemArtifact } from "devnet/viem"
import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"
import type { Abi } from "viem"

import type { counterAbi } from "../test/fixtures/contracts/counter.ts"

declare const abi: typeof counterAbi

describe("artifacts", () => {
  it("types an artifact by its pinned ABI, and by Abi without one", () => {
    expect(loadFoundryArtifact("out/Counter.sol/Counter.json")).type.toBe<Promise<ViemArtifact<Abi>>>()
    expect(loadHardhatArtifact({ artifacts: "artifacts", contract: "Counter.sol:Counter" }, { abi })).type.toBe<
      Promise<ViemArtifact<typeof counterAbi>>
    >()
  })

  it("names contracts as File.sol:Contract", () => {
    expect(loadFoundryArtifact).type.not.toBeCallableWith({ out: "out", contract: "Counter" })
  })

  it("loads as an effect that needs nothing", () => {
    expect(Artifact.loadFoundry({ out: "out", contract: "Counter.sol:Counter" }, { abi })).type.toBe<
      Effect.Effect<ViemArtifact<typeof counterAbi>, DevnetError.DevnetError>
    >()
  })
})
