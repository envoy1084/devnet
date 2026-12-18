import { assert, describe, layer } from "@effect/vitest"
import { use } from "devnet/effect/internal/chainUse"
import { findErc20BalanceSlot, fundErc20 } from "devnet/viem"
import * as Effect from "effect/Effect"
import { type Abi, type Address, erc20Abi, type Hex } from "viem"

import { tokenAbi, tokenBytecode } from "../fixtures/contracts/token.ts"
import {
  tokenPackedAbi,
  tokenPackedBytecode,
  tokenProxyAbi,
  tokenProxyBytecode,
  tokenSharesAbi,
  tokenSharesBytecode,
  tokenSoladyAbi,
  tokenSoladyBytecode,
  tokenVyperOrderAbi,
  tokenVyperOrderBytecode
} from "../fixtures/contracts/tokens.ts"
import { isolated, TestChain } from "./chain.test-utils.ts"

const holder: Address = "0x00000000000000000000000000000000000000aa"
const second: Address = "0x00000000000000000000000000000000000000bb"
const amount = BigInt("123456789000000000000")

type Client = TestChain["Service"]["client"]

const deploy = (client: Client, abi: Abi, bytecode: Hex, args: ReadonlyArray<unknown> = []) =>
  use(client, async (c) =>
    (await c.waitForTransactionReceipt({
      hash: await c.deployContract({ abi, bytecode, args } as never)
    })).contractAddress!)

const balanceOf = (client: Client, token: Address, address: Address) =>
  use(client, (c) => c.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [address] }))

const fund = (client: Client, token: Address, to: Address, mint?: (amount: bigint) => Promise<unknown>) =>
  use(client, (c) => fundErc20(c, { token, to, amount, mint }))

layer(TestChain.layer, { excludeTestServices: true })((it) => {
  describe("fundErc20", () => {
    it.effect("sets the exact balance on every storage layout", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const implementation = yield* deploy(client, tokenAbi, tokenBytecode)
          const tokens = {
            solidity: yield* deploy(client, tokenAbi, tokenBytecode),
            vyper: yield* deploy(client, tokenVyperOrderAbi, tokenVyperOrderBytecode),
            solady: yield* deploy(client, tokenSoladyAbi, tokenSoladyBytecode),
            proxy: yield* deploy(client, tokenProxyAbi, tokenProxyBytecode, [implementation])
          }
          // Funds, then reads the balance back: sequential, as `Effect.all` runs by default.
          const funded = yield* Effect.forEach(Object.entries(tokens), ([name, token]) =>
            Effect.map(
              Effect.all([fund(client, token, holder), balanceOf(client, token, holder)]),
              ([{ strategy }, balance]) => [name, [strategy, balance]] as const
            ))

          assert.deepStrictEqual(Object.fromEntries(funded), {
            solidity: ["slot", amount],
            vyper: ["slot", amount],
            solady: ["slot", amount],
            proxy: ["slot", amount]
          })
        })
      ))

    it.effect("keeps packed flags when a revert replaces a cached token at the same address", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const previous = yield* isolated(() =>
            Effect.gen(function*() {
              const token = yield* deploy(client, tokenAbi, tokenBytecode)
              yield* fund(client, token, holder)
              return token
            })
          )
          const token = yield* deploy(client, tokenPackedAbi, tokenPackedBytecode)
          assert.strictEqual(token, previous)
          yield* use(client, async (c) =>
            c.waitForTransactionReceipt({
              hash: await c.writeContract({
                address: token,
                abi: tokenPackedAbi,
                functionName: "setFlag",
                args: [holder]
              })
            }))
          yield* fund(client, token, holder)
          const flagged = yield* use(
            client,
            (c) => c.readContract({ address: token, abi: tokenPackedAbi, functionName: "flagged", args: [holder] })
          )

          assert.strictEqual(yield* balanceOf(client, token, holder), amount)
          assert.isTrue(flagged)
        })
      ))

    it.effect("a found layout serves the next holder directly", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const token = yield* deploy(client, tokenVyperOrderAbi, tokenVyperOrderBytecode)
          const first = yield* fund(client, token, holder)
          const next = yield* fund(client, token, second)

          assert.strictEqual(yield* balanceOf(client, token, second), amount)
          assert.deepStrictEqual([first.strategy, next.strategy], ["slot", "cached"])
        })
      ))

    it.effect("a rebasing token needs mint, and fails clearly without it", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const token = yield* deploy(client, tokenSharesAbi, tokenSharesBytecode)
          const error = yield* Effect.flip(fund(client, token, holder))
          const mint = (value: bigint) =>
            client.writeContract({ address: token, abi: tokenSharesAbi, functionName: "mint", args: [holder, value] })
              .then((hash) => client.waitForTransactionReceipt({ hash }))
          const { strategy } = yield* fund(client, token, holder, mint)

          assert.strictEqual(error.reason._tag, "FundingFailed")
          assert.strictEqual(strategy, "mint")
          assert.strictEqual(yield* balanceOf(client, token, holder), amount)
        })
      ))
  })

  describe("findErc20BalanceSlot", () => {
    it.effect("finds each layout without changing anything", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const solidity = yield* deploy(client, tokenAbi, tokenBytecode)
          const vyper = yield* deploy(client, tokenVyperOrderAbi, tokenVyperOrderBytecode)
          const solady = yield* deploy(client, tokenSoladyAbi, tokenSoladyBytecode)
          const packed = yield* deploy(client, tokenPackedAbi, tokenPackedBytecode)
          const head = yield* use(client, (c) => c.getBlock())
          const found = yield* Effect.forEach(
            [solidity, vyper, solady, packed],
            (token) => use(client, (c) => findErc20BalanceSlot(c, { token, holder }))
          )

          assert.deepStrictEqual(found[0]!.layout, { kind: "mapping", slot: BigInt(0), order: "key-slot" })
          assert.deepStrictEqual(found[1]!.layout, { kind: "mapping", slot: BigInt(3), order: "slot-key" })
          assert.strictEqual(found[2]!.layout.kind, "raw")
          assert.strictEqual(found[3]!.bits, 255)
          assert.strictEqual((yield* use(client, (c) => c.getBlock())).hash, head.hash)
          assert.strictEqual(yield* balanceOf(client, solidity, holder), BigInt(0))
        })
      ))
  })
})
