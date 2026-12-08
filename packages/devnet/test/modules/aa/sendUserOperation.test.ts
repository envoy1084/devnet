import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { concat, encodeFunctionData, erc20Abi, parseEther } from "viem"
import { privateKeyToAccount } from "viem/accounts"

import * as Bundler from "devnet/effect/Bundler"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Snapshot from "devnet/effect/Snapshot"
import { aa } from "devnet/modules/aa"
import { tokens } from "devnet/modules/tokens"

import { anvilServices } from "../../anvil.test-utils.ts"

// Manual bundling: nothing lands unless sendUserOperation flushes, or a client bundles on receipt.
class Local extends Devnet.make("aa-operations").add({ l1: Chain.ethereum() }).enable(
  tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } }),
  aa({ chains: ["l1"], accounts: ["simple", "simple7702"], bundler: Bundler.dev({ bundling: "manual" }) })
) {}

const recipient = "0x00000000000000000000000000000000000000f2"
let label = 0xd100
const ownerOf = () => privateKeyToAccount(`0x${(label++).toString(16).padStart(64, "0")}`)

const l1Chain = Devnet.chain(Local, "l1")
const isolated = <A, E, R>(body: (l1: Effect.Success<typeof l1Chain>) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* l1Chain
    yield* Effect.acquireRelease(
      Effect.orDie(Snapshot.take(Local)),
      (snapshot) => Effect.orDie(Snapshot.revert(Local, snapshot))
    )
    return yield* body(l1)
  }))

describe("aa sendUserOperation", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("deploys and calls, self-paid, and returns once the receipt exists", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const account = yield* l1.aa.accounts.simple({ owner: ownerOf(), entryPoint: "0.7" })
            yield* l1.setBalance({ address: account.address, value: parseEther("2") })
            const { receipt } = yield* l1.aa.sendUserOperation({
              account,
              calls: [{ to: recipient, value: parseEther("1") }]
            })

            assert.isTrue(receipt.success)
            assert.strictEqual(yield* l1.use((client) => client.getBalance({ address: recipient })), parseEther("1"))
          })
        ))

      it.effect("signs a 7702 account's authorization itself, once", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const owner = ownerOf()
            const account = yield* l1.aa.accounts.simple7702({ owner, entryPoint: "0.8" })
            const first = yield* l1.aa.sendUserOperation({ account, calls: [{ to: recipient }], sponsor: true })
            const code = yield* l1.use((client) => client.getCode({ address: owner.address }))
            const second = yield* l1.aa.sendUserOperation({ account, calls: [{ to: recipient }], sponsor: true })

            assert.isTrue(first.receipt.success)
            assert.isTrue(second.receipt.success)
            assert.strictEqual(
              code,
              concat(["0xef0100", l1.aa.addresses["simple7702-account@0.8"]!.toLowerCase() as `0x${string}`])
            )
          })
        ))

      it.effect("fails with UserOperationReverted and the decoded error when the call reverts", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const account = yield* l1.aa.accounts.simple({ owner: ownerOf(), entryPoint: "0.7" })
            const transfer = {
              to: l1.tokens.USDC.address,
              data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [recipient, BigInt(1)] })
            }
            // Estimation refuses a reverting call, so the limits are fixed.
            const gas = {
              callGasLimit: BigInt(200_000),
              verificationGasLimit: BigInt(400_000),
              preVerificationGas: BigInt(60_000),
              paymasterVerificationGasLimit: BigInt(100_000),
              paymasterPostOpGasLimit: BigInt(100_000)
            }
            const refused = yield* Effect.flip(l1.aa.sendUserOperation({ account, calls: [transfer], sponsor: true }))
            const error = yield* Effect.flip(
              l1.aa.sendUserOperation({ account, calls: [transfer], sponsor: true, gas })
            )
            const allowed = yield* l1.aa.sendUserOperation({
              account,
              calls: [transfer],
              sponsor: true,
              gas,
              allowFailure: true
            })

            assert.include(refused.message, "reverted")
            assert.strictEqual(error.reason._tag, "UserOperationReverted")
            assert.strictEqual((error.reason as { readonly decoded?: string }).decoded, "InsufficientBalance()")
            assert.isFalse(allowed.receipt.success)
          })
        ))

      it.effect("deploys a factory account by a transaction, then sends without init code", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            // SimpleAccount's v0.8 factory takes calls from its SenderCreator only.
            const account = yield* l1.aa.accounts.simple({ owner: ownerOf(), entryPoint: "0.8" })
            const deployed = yield* l1.aa.deploy(account)
            const again = yield* l1.aa.deploy(account)
            const { receipt } = yield* l1.aa.sendUserOperation({ account, calls: [{ to: recipient }], sponsor: true })
            const factoryArgs = yield* l1.use(() => account.getFactoryArgs())

            assert.strictEqual(deployed?.status, "success")
            assert.isUndefined(again)
            assert.isTrue(receipt.success)
            // A deployed account gives no init code.
            assert.isUndefined(factoryArgs.factory)
            assert.isDefined(yield* l1.use((client) => client.getCode({ address: account.address })))
          })
        ))

      it.effect("delegates a 7702 account by a type-4 transaction from devnet's relayer", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const owner = ownerOf()
            const account = yield* l1.aa.accounts.simple7702({ owner, entryPoint: "0.9" })
            const deployed = yield* l1.aa.deploy(account)
            const ownerNonce = yield* l1.use((client) => client.getTransactionCount({ address: owner.address }))

            assert.strictEqual(deployed?.status, "success")
            assert.strictEqual(ownerNonce, 1)
            assert.isUndefined(yield* l1.aa.deploy(account))
          })
        ))

      it.effect("lands a manual-mode operation for a client that bundles on receipt, without a flush", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const account = yield* l1.aa.accounts.simple({ owner: ownerOf(), entryPoint: "0.7" })
            const receipt = yield* l1.use(async () => {
              const client = l1.aa.bundler!.client({ account, sponsor: true, bundleOnReceipt: true })
              const hash = await client.sendUserOperation({ calls: [{ to: recipient }] })
              return client.waitForUserOperationReceipt({ hash, timeout: 2_000 })
            })

            assert.isTrue(receipt.success)
          })
        ))
    }
  )
})
