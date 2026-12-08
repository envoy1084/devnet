import { assert, describe, it } from "@effect/vitest"
import { erc20Abi } from "viem"

import * as ContractRef from "devnet/effect/ContractRef"

describe("ContractRef", () => {
  describe("make", () => {
    it("keeps the address, ABI, label and chain id", () => {
      const usdc = ContractRef.make({
        label: "USDC",
        abi: erc20Abi,
        address: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
        chainId: 31337
      })

      assert.strictEqual(usdc.label, "USDC")
      assert.strictEqual(usdc.abi, erc20Abi)
      assert.isUndefined(usdc.codeHash)
      assert.deepStrictEqual(usdc.toJSON(), {
        _id: "ContractRef",
        label: "USDC",
        address: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
        chainId: 31337
      })
    })
  })

  describe("isContractRef", () => {
    it("rejects plain objects with the same fields", () => {
      assert.isFalse(ContractRef.isContractRef({ label: "USDC", abi: erc20Abi, address: "0x", chainId: 1 }))
    })
  })
})
