import { assert, describe, it, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { erc20Abi } from "viem"

import * as ContractRef from "devnet/effect/ContractRef"
import { use } from "devnet/effect/internal/chainUse"
import { contractsIn, decode, encode, invalidPath, rehydrate } from "devnet/effect/internal/moduleData"
import { getAbiRegistry } from "devnet/viem"

import { tokenAbi } from "../../fixtures/contracts/token.ts"
import { isolated, TestChain } from "../../viem/chain.test-utils.ts"

const address = "0x5FbDB2315678afecb367f032d93F642f64180aa3"
const ref = (label: string, abi: typeof erc20Abi | typeof tokenAbi = erc20Abi) =>
  ContractRef.make({ label, abi, address, chainId: 31337 })

describe("moduleData", () => {
  describe("invalidPath", () => {
    it("accepts JSON values, bigints and contract references", () => {
      assert.isUndefined(invalidPath({ a: [1, "x", null, true, BigInt(2)], b: { c: ref("USDC") }, d: undefined }))
    })

    it("names the path of the first value that cannot be stored", () => {
      assert.strictEqual(invalidPath({ pools: [{ fn: () => 1 }] }), "data.pools[0].fn is a function")
      assert.strictEqual(invalidPath({ at: new Date(0) }), "data.at is a Date")
      assert.strictEqual(invalidPath({ list: [1, undefined] }), "data.list[1] is undefined")
      assert.strictEqual(invalidPath({ ratio: Number.NaN }), "data.ratio is NaN")
      assert.strictEqual(invalidPath({ tag: Symbol("x") }), "data.tag is a symbol")
      assert.strictEqual(invalidPath({ byOwner: new Map() }), "data.byOwner is a Map")
    })
  })

  describe("encode", () => {
    it("round-trips nested data with bigints and references", () => {
      const data = { fee: BigInt(30), tokens: [ref("USDC"), ref("DAI")], meta: { name: "x", count: 2, none: null } }
      const decoded = decode(encode(data)) as typeof data

      assert.strictEqual(decoded.fee, BigInt(30))
      assert.deepStrictEqual(decoded.meta, data.meta)
      assert.isTrue(ContractRef.isContractRef(decoded.tokens[0]))
      assert.strictEqual(decoded.tokens[1]!.label, "DAI")
      assert.deepStrictEqual(decoded.tokens[1]!.abi, erc20Abi)
    })

    it("stores each ABI once", () => {
      const tokens = Array.from({ length: 20 }, (_, index) => ref(`T${index}`))
      const encoded = encode({ tokens, other: ref("other", tokenAbi) })

      assert.strictEqual(Object.keys(encoded.abis).length, 2)
    })

    it("survives structured cloning and JSON", () => {
      const encoded = encode({ amount: BigInt(10) ** BigInt(30), usdc: ref("USDC") })
      const cloned = structuredClone(JSON.parse(JSON.stringify(encoded)))

      assert.deepStrictEqual(decode(cloned), decode(encoded))
    })

    it("drops object fields that are undefined", () => {
      assert.deepStrictEqual(encode({ a: 1, b: undefined }).data, { a: 1 })
    })
  })

  describe("contractsIn", () => {
    it("finds references at any depth, in order", () => {
      const found = contractsIn({ a: ref("A"), b: [{ c: ref("C") }], d: { e: { f: ref("F") } } })

      assert.deepStrictEqual(found.map((contract) => contract.label), ["A", "C", "F"])
    })
  })

  layer(TestChain.layer)((it) => {
    it.effect("rehydrates references into contracts bound to the chain and registers their labels", () =>
      isolated(({ client, token }) =>
        Effect.gen(function*() {
          const usdc = ContractRef.make({ label: "USDC", abi: tokenAbi, address: token, chainId: client.chain.id })
          const { contracts, data } = rehydrate({ usdc, again: [usdc] }, client)
          const rehydrated = data as {
            readonly usdc: ContractRef.Contract<typeof tokenAbi, "USDC">
            readonly again: ReadonlyArray<unknown>
          }

          const supply = yield* use(client, () => rehydrated.usdc.read.totalSupply())
          assert.strictEqual(typeof supply, "bigint")
          assert.strictEqual(rehydrated.usdc.label, "USDC")
          assert.strictEqual(rehydrated.again[0], rehydrated.usdc)
          assert.strictEqual(contracts.size, 1)
          assert.strictEqual(getAbiRegistry(client).lookup(token)?.label, "USDC")
        })
      ))
  })
})
