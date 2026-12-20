import { assert, describe, layer } from "@effect/vitest"
import { use } from "devnet/effect/internal/chainUse"
import { createDevnetWallet, type DevnetWalletOptions } from "devnet/viem"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, verifyMessage, verifyTypedData } from "viem"

import { outerAbi } from "../fixtures/contracts/revert.ts"
import { isolated, TestChain, type TestChainService } from "./chain.test-utils.ts"

const alice: Address = "0x00000000000000000000000000000000000a11ce"
const bob: Address = "0x0000000000000000000000000000000000000b0b"

const walletOn = (chain: TestChainService, options: DevnetWalletOptions = {}) =>
  createDevnetWallet(chain.client, { account: chain.client.account, ...options })

const balances = (chain: TestChainService) =>
  use(chain.client, (c) => Promise.all([c.getBalance({ address: alice }), c.getBalance({ address: bob })]))

const failing = (chain: TestChainService) => ({
  to: chain.outer,
  data: encodeFunctionData({ abi: outerAbi, functionName: "callFail", args: ["no"] })
})

layer(TestChain.layer, { excludeTestServices: true })((it) => {
  describe("createDevnetWallet", () => {
    it.effect("sends an atomic bundle that viem's sendCalls and waitForCallsStatus read", () =>
      isolated((chain) =>
        Effect.gen(function*() {
          const wallet = walletOn(chain, { atomic: true })

          const capabilities = yield* use(wallet.client, (c) => c.getCapabilities({ chainId: chain.client.chain.id }))
          const result = yield* use(wallet.client, async (c) => {
            const { id } = await c.sendCalls({
              calls: [{ to: alice, value: BigInt(1) }, { to: bob, value: BigInt(2) }],
              forceAtomic: true
            })
            return c.waitForCallsStatus({ id })
          })

          assert.deepStrictEqual(capabilities.atomic, { status: "supported" })
          assert.strictEqual(result.status, "success")
          assert.isTrue(result.atomic)
          assert.deepStrictEqual(result.receipts?.map((receipt) => receipt.status), ["success", "success"])
          assert.deepStrictEqual(yield* balances(chain), [BigInt(1), BigInt(2)])
        })
      ))

    it.effect("reverts every call of an atomic bundle when one fails", () =>
      isolated((chain) =>
        Effect.gen(function*() {
          const wallet = walletOn(chain, { atomic: true })

          const result = yield* use(wallet.client, async (c) => {
            const { id } = await c.sendCalls({ calls: [{ to: alice, value: BigInt(1) }, failing(chain)] })
            return c.waitForCallsStatus({ id })
          })

          assert.strictEqual(result.statusCode, 500)
          assert.deepStrictEqual(result.receipts, [])
          assert.deepStrictEqual(yield* balances(chain), [BigInt(0), BigInt(0)])
        })
      ))

    it.effect("keeps the calls before a failure when bundles are not atomic, and refuses atomicRequired", () =>
      isolated((chain) =>
        Effect.gen(function*() {
          const wallet = walletOn(chain)

          const result = yield* use(wallet.client, async (c) => {
            const { id } = await c.sendCalls({
              calls: [{ to: alice, value: BigInt(1) }, failing(chain), { to: bob, value: BigInt(2) }]
            })
            return c.getCallsStatus({ id })
          })
          const refused = yield* Effect.flip(
            use(wallet.client, (c) => c.sendCalls({ calls: [{ to: bob, value: BigInt(2) }], forceAtomic: true }))
          )

          assert.strictEqual(result.statusCode, 600)
          assert.isFalse(result.atomic)
          assert.lengthOf(result.receipts ?? [], 1)
          assert.deepStrictEqual(yield* balances(chain), [BigInt(1), BigInt(0)])
          assert.deepInclude(refused.reason, { _tag: "RpcFailed", code: 5760 })
        })
      ))

    it.effect("rejects every send after the rejectAfter-th with 4001", () =>
      isolated((chain) =>
        Effect.gen(function*() {
          const wallet = walletOn(chain, { atomic: true, rejectAfter: 1 })

          yield* use(wallet.client, (c) => c.sendTransaction({ to: alice, value: BigInt(1) }))
          const transaction = yield* Effect.flip(
            use(wallet.client, (c) => c.sendTransaction({ to: bob, value: BigInt(2) }))
          )
          const bundle = yield* Effect.flip(
            use(wallet.client, (c) => c.sendCalls({ calls: [{ to: bob, value: BigInt(2) }] }))
          )

          assert.deepInclude(transaction.reason, { _tag: "RpcFailed", code: 4001 })
          assert.deepInclude(bundle.reason, { _tag: "RpcFailed", code: 4001 })
          assert.deepStrictEqual(yield* balances(chain), [BigInt(1), BigInt(0)])
        })
      ))

    it.effect("reports a paymaster only when asked, and refuses a capability it lacks", () =>
      isolated((chain) =>
        Effect.gen(function*() {
          const id = chain.client.chain.id
          const plain = walletOn(chain)
          const sponsored = walletOn(chain, { paymaster: true })
          const sponsoredCall = {
            calls: [{ to: alice, value: BigInt(1) }],
            capabilities: { paymasterService: { url: "http://paymaster.test" } }
          }

          const reported = yield* use(sponsored.client, (c) => c.getCapabilities({ chainId: id }))
          const refused = yield* Effect.flip(use(plain.client, (c) => c.sendCalls(sponsoredCall)))
          yield* use(sponsored.client, (c) => c.sendCalls(sponsoredCall))

          assert.deepStrictEqual(reported.paymasterService, { supported: true })
          assert.deepInclude(refused.reason, { _tag: "RpcFailed", code: 5700 })
          assert.deepStrictEqual(yield* balances(chain), [BigInt(1), BigInt(0)])
        })
      ))

    it.effect("signs messages and typed data with integer fields as its account", () =>
      isolated((chain) =>
        Effect.gen(function*() {
          const wallet = walletOn(chain)
          const address = wallet.account.address
          const typedData = {
            domain: { name: "Devnet", version: "1", chainId: BigInt(chain.client.chain.id) },
            types: { Order: [{ name: "amount", type: "uint256" }, { name: "maker", type: "address" }] },
            primaryType: "Order",
            message: { amount: BigInt(10) ** BigInt(20), maker: alice }
          } as const

          const [message, typed] = yield* use(wallet.client, (c) =>
            Promise.all([c.signMessage({ message: "hello" }), c.signTypedData(typedData)]))

          assert.isTrue(
            yield* Effect.promise(() =>
              verifyMessage({ address, message: "hello", signature: message })
            )
          )
          assert.isTrue(yield* Effect.promise(() => verifyTypedData({ address, ...typedData, signature: typed })))
          assert.deepStrictEqual(wallet.requests.filter((method) => method.includes("sign")), [
            "personal_sign",
            "eth_signTypedData_v4"
          ])
        })
      ))

    it.effect("reports the chain id it is given and refuses to switch", () =>
      isolated((chain) =>
        Effect.gen(function*() {
          const wallet = walletOn(chain, { chainId: 10 })

          const reported = yield* use(wallet.client, (c) => c.getChainId())
          const switched = yield* Effect.flip(use(wallet.client, (c) => c.switchChain({ id: chain.client.chain.id })))
          const sent = yield* Effect.flip(
            use(wallet.client, (c) => c.sendCalls({ calls: [{ to: alice, value: BigInt(1) }] }))
          )

          assert.strictEqual(reported, 10)
          assert.deepInclude(switched.reason, { _tag: "RpcFailed", code: 4902 })
          assert.deepInclude(sent.reason, { _tag: "RpcFailed", code: 5710 })
        })
      ))
  })
})
