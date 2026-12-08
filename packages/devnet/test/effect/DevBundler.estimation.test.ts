import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { type Address, concat, type Hex } from "viem"
import { formatUserOperationRequest, type UserOperation } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import type * as DevnetError from "devnet/effect/DevnetError"

import { anvilServices } from "../anvil.test-utils.ts"
import {
  aaContracts,
  deployTestAccount,
  entryPointAddress,
  signedOperation,
  simpleAccount,
  testAccountCalls,
  testAccountOperation,
  versions
} from "./bundler/bundler.test-utils.ts"

class Local extends Devnet.make("bundler-estimation").add({
  l1: Chain.ethereum(),
  old: Chain.ethereum({ hardfork: "cancun" }),
  op: Chain.opStack({ parent: "l1", chainId: 901 })
}).enable(aaContracts(["l1", "old", "op"])) {}

interface Estimate {
  readonly preVerificationGas: Hex
  readonly verificationGasLimit: Hex
  readonly callGasLimit: Hex
}

const estimateOn = Effect.fnUntraced(function*(
  chain: Chain.Handle<string, any>,
  op: UserOperation,
  entryPoint: Address,
  stateOverride?: unknown
) {
  const bundler = yield* DevBundler.make({ rpc: chain })
  return (yield* bundler.request({
    method: "eth_estimateUserOperationGas",
    params: [formatUserOperationRequest(op), entryPoint, ...(stateOverride === undefined ? [] : [stateOverride])]
  })) as Estimate
})

const reasonOf = (error: DevnetError.DevnetError) =>
  error.reason as { readonly code?: number; readonly reason?: string; readonly data?: string }

describe("DevBundler estimation", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      for (const [index, version] of versions.entries()) {
        it.effect(`estimates limits an op executes with, on EntryPoint v${version}`, () =>
          Effect.scoped(Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Local, "l1")
            const op = yield* l1.use(async (client) => {
              const account = await simpleAccount(
                client,
                version,
                privateKeyToAccount(`0x${(0xe100 + index).toString(16).padStart(64, "0")}`)
              )
              return signedOperation(account, version, l1.chainId, { to: "0x00000000000000000000000000000000000000bb" })
            })
            const estimate = yield* estimateOn(l1, op, entryPointAddress(version))

            assert.isAbove(Number(estimate.verificationGasLimit), 50_000)
            assert.isAbove(Number(estimate.callGasLimit), 0)
            assert.isAbove(Number(estimate.preVerificationGas), 21_000)
          })))
      }

      it.effect("searches for the gas a call that checks gasleft() needs", () =>
        Effect.scoped(Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const account = yield* l1.use((client) => deployTestAccount(client))
          const estimate = yield* estimateOn(
            l1,
            testAccountOperation(account, testAccountCalls.needsGas(BigInt(400_000))),
            entryPointAddress("0.7")
          )

          // The probe measures a few thousand gas; only the search finds the 400,000 the call insists on.
          assert.isAbove(Number(estimate.callGasLimit), 400_000)
          assert.isBelow(Number(estimate.callGasLimit), 480_000)
        })))

      it.effect("fails with -32521 and the revert data when the call reverts", () =>
        Effect.scoped(Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const account = yield* l1.use((client) => deployTestAccount(client))
          const error = yield* Effect.flip(
            estimateOn(l1, testAccountOperation(account, testAccountCalls.refuse(BigInt(7))), entryPointAddress("0.7"))
          )

          assert.strictEqual(reasonOf(error).code, -32521)
          assert.include(String(reasonOf(error).data), "0x")
        })))

      it.effect("charges EIP-7623's calldata floor on Prague, not on Cancun", () =>
        Effect.scoped(Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const old = yield* Devnet.chain(Local, "old")
          // 40 KB of zeros: 160,000 gas as calldata, but 400,000 under the floor (10 per token, a zero byte is one).
          const heavy = concat([testAccountCalls.needsGas(BigInt(0)), `0x${"00".repeat(40_000)}`])
          const onPrague = yield* estimateOn(
            l1,
            testAccountOperation(yield* l1.use((client) => deployTestAccount(client)), heavy),
            entryPointAddress("0.7")
          )
          const onCancun = yield* estimateOn(
            old,
            testAccountOperation(yield* old.use((client) => deployTestAccount(client)), heavy),
            entryPointAddress("0.7")
          )

          assert.isAbove(Number(onPrague.preVerificationGas), Number(onCancun.preVerificationGas) + 100_000)
        })))

      it.effect("adds the L1 data fee on an OP Stack chain", () =>
        Effect.scoped(Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const op = yield* Devnet.chain(Local, "op")
          const call = testAccountCalls.needsGas(BigInt(0))
          const onL1 = yield* estimateOn(
            l1,
            testAccountOperation(yield* l1.use((client) => deployTestAccount(client)), call),
            entryPointAddress("0.7")
          )
          // A GasPriceOracle that charges 10^15 wei for any calldata (anvil's OP mode has no predeploy there).
          yield* op.use((client) =>
            client.setCode({
              address: "0x420000000000000000000000000000000000000F",
              bytecode: `0x7f${(BigInt(10) ** BigInt(15)).toString(16).padStart(64, "0")}60005260206000f3`
            })
          )
          const onOp = yield* estimateOn(
            op,
            testAccountOperation(yield* op.use((client) => deployTestAccount(client)), call),
            entryPointAddress("0.7")
          )

          assert.isAbove(Number(onOp.preVerificationGas), Number(onL1.preVerificationGas))
        })))

      it.effect("applies the request's state override", () =>
        Effect.scoped(Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const account = yield* l1.use((client) => deployTestAccount(client))
          // The override replaces the account's code with code that always reverts, so the op cannot validate.
          const error = yield* Effect.flip(
            estimateOn(
              l1,
              testAccountOperation(account, testAccountCalls.needsGas(BigInt(0))),
              entryPointAddress("0.7"),
              {
                [account]: { code: "0x60006000fd" }
              }
            )
          )

          assert.isDefined(reasonOf(error).code)
        })))
    }
  )
})
