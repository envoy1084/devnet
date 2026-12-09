import { createDevnet, defineDevnet, ethereum } from "devnet"
import { deployArtifact, type DeployArtifactParameters } from "devnet/viem"
import { describe, expect, it } from "tstyche"
import type { Abi, Client } from "viem"

import type { counterAbi } from "../test/fixtures/contracts/counter.ts"
import type { mathLibAbi } from "../test/fixtures/contracts/linked.ts"

declare const client: Client
declare const counter: { readonly abi: typeof counterAbi; readonly bytecode: `0x${string}` }
declare const mathLib: { readonly abi: typeof mathLibAbi; readonly bytecode: `0x${string}` }

describe("deployArtifact", () => {
  it("requires constructor arguments, typed, when the constructor takes them", () => {
    expect(deployArtifact).type.toBeCallableWith(client, { artifact: counter, args: [BigInt(1)] })
    expect(deployArtifact).type.not.toBeCallableWith(client, { artifact: counter })
    expect(deployArtifact).type.not.toBeCallableWith(client, { artifact: counter, args: ["1"] })
  })

  it("takes none for a constructor without arguments, and any for an unknown ABI", () => {
    expect(deployArtifact).type.toBeCallableWith(client, { artifact: mathLib })
    expect<DeployArtifactParameters<Abi>>().type.toBeAssignableFrom({
      artifact: { abi: [] as Abi, bytecode: "0x" as const }
    })
  })

  it("returns a contract instance typed by the ABI", async () => {
    const { contract } = await deployArtifact(client, { artifact: counter, args: [BigInt(1)] })
    expect(contract.read.count()).type.toBe<Promise<bigint>>()
  })
})

describe("deploy on a chain handle", () => {
  it("writes through the chain's client, so a write needs no chain", async () => {
    const devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
    const { contract } = await devnet.l1.deploy({ artifact: counter, args: [BigInt(1)] })
    expect(contract.write.increment).type.toBeCallableWith({ account: devnet.accounts[0]! })
  })
})

describe("client.devnet", () => {
  it("keeps deployArtifact's ABI type", async () => {
    const devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
    const deployed = await devnet.l1.client.devnet.deployArtifact({ artifact: counter, args: [BigInt(1)] })
    expect(deployed.abi).type.toBe<typeof counterAbi>()
    expect(devnet.l1.client.devnet.deployArtifact).type.not.toBeCallableWith({ artifact: counter, args: ["1"] })
  })
})
