import { describe, expect, it } from "tstyche"
import type { Address } from "viem"

import type * as ContractRef from "devnet/effect/ContractRef"

import type { vaultAbi, wethAbi } from "./fixtures/standIns.ts"

type Data = {
  readonly vault: ContractRef.ContractRef<typeof vaultAbi, "vault">
  readonly pools: ReadonlyArray<{ readonly weth: ContractRef.ContractRef<typeof wethAbi, "weth">; readonly fee: 30n }>
  readonly owner: Address
}

declare const data: ContractRef.Rehydrated<Data>

describe("ContractRef", () => {
  it("Rehydrated gives exact contract types and keeps other values", () => {
    expect(data.vault.read.totalAssets()).type.toBe<Promise<bigint>>()
    expect(data.vault.label).type.toBe<"vault">()
    expect(data.vault.write.deposit).type.toBeCallableWith([1n])
    expect(data.pools[0]!.weth.read.balanceOf).type.toBeCallableWith(["0x0000000000000000000000000000000000000001"])
    expect(data.pools[0]!.fee).type.toBe<30n>()
    expect(data.owner).type.toBe<Address>()
  })

  it("In finds references at any depth", () => {
    expect<ContractRef.In<Data>>().type.toBe<
      ContractRef.ContractRef<typeof vaultAbi, "vault"> | ContractRef.ContractRef<typeof wethAbi, "weth">
    >()
  })
})
