import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { type Address, type Client, encodeFunctionData, type Hex, parseEther, toHex } from "viem"
import { formatUserOperationRequest, type UserOperation } from "viem/account-abstraction"
import { deployContract, waitForTransactionReceipt, writeContract } from "viem/actions"

import { anvilServices } from "../../../anvil.test-utils.ts"
import {
  aggregatedAccountAbi,
  aggregatedAccountBytecode,
  testAggregatorAbi,
  testAggregatorBytecode
} from "../../../fixtures/contracts/aggregation.ts"
import { aaContracts, entryPointAddress } from "../bundler.test-utils.ts"
import { deployProbes, operationFor, rejectionOf } from "./probes.ts"

class Local extends Devnet.make("erc7562-aggregation").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const deploy = async (client: Client, abi: ReadonlyArray<unknown>, bytecode: Hex, args?: ReadonlyArray<unknown>) => {
  const account = (client as { readonly account?: unknown }).account
  const hash = await deployContract(client as never, { abi, bytecode, args, account } as never)
  return (await waitForTransactionReceipt(client as never, { hash })).contractAddress! as Address
}

// An aggregator (staked with `entryPoint` when asked) and `count` funded accounts that name it.
const aggregated = (l1: Chain.Handle<"l1", any>, count: number, stake?: Address) =>
  l1.use(async (client) => {
    const aggregator = await deploy(client, testAggregatorAbi, testAggregatorBytecode)
    if (stake !== undefined) {
      const hash = await writeContract(client as never, {
        address: aggregator,
        abi: testAggregatorAbi,
        functionName: "addStake",
        args: [stake, 86_400],
        value: parseEther("1"),
        account: (client as { readonly account?: unknown }).account
      } as never)
      await waitForTransactionReceipt(client as never, { hash })
    }
    const accounts: Array<Address> = []
    for (let index = 0; index < count; index++) {
      const account = await deploy(client, aggregatedAccountAbi, aggregatedAccountBytecode, [aggregator])
      await client.request({ method: "anvil_setBalance" as never, params: [account, toHex(parseEther("10"))] as never })
      accounts.push(account)
    }
    return { aggregator, accounts }
  })

const operation = (sender: Address, signature: string): UserOperation<"0.7"> => ({
  sender,
  nonce: BigInt(0),
  callData: encodeFunctionData({ abi: aggregatedAccountAbi, functionName: "execute" }),
  callGasLimit: BigInt(100_000),
  verificationGasLimit: BigInt(300_000),
  preVerificationGas: BigInt(80_000),
  maxFeePerGas: BigInt(2_000_000_000),
  maxPriorityFeePerGas: BigInt(1_000_000_000),
  signature: toHex(signature)
})

const send = (bundler: DevBundler.Service, op: UserOperation, entryPoint: Address) =>
  Effect.exit(
    bundler.request({ method: "eth_sendUserOperation", params: [formatUserOperationRequest(op), entryPoint] })
  )

const withBundler = Effect.fnUntraced(function*<A, E, R>(
  options: Partial<DevBundler.Options>,
  body: (bundler: DevBundler.Service, l1: Chain.Handle<"l1", any>) => Effect.Effect<A, E, R>
) {
  const l1 = yield* Devnet.chain(Local, "l1")
  yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
  const bundler = yield* DevBundler.make({ rpc: l1, bundling: "manual", http: false, ...options })
  return yield* body(bundler, l1)
}, Effect.scoped)

describe("signature aggregation", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      for (const version of ["0.7", "0.8", "0.9"] as const) {
        it.effect(`bundles aggregated ops with handleAggregatedOps on EntryPoint v${version}`, () =>
          withBundler({}, (bundler, l1) =>
            Effect.gen(function*() {
              const entryPoint = entryPointAddress(version)
              const { accounts } = yield* aggregated(l1, 2)
              const hashes = yield* Effect.forEach(
                accounts,
                (account, index) =>
                  Effect.flatMap(send(bundler, operation(account, `signature-${index}`), entryPoint), (exit) => exit)
              )
              const bundles = yield* bundler.flush
              const receipts = yield* Effect.forEach(hashes, (hash) =>
                bundler.request({ method: "eth_getUserOperationReceipt", params: [hash] }))
              const found = yield* bundler.request({ method: "eth_getUserOperationByHash", params: [hashes[0]] })
              const sent = yield* l1.use((client) =>
                client.request({ method: "eth_getTransactionByHash", params: [bundles[0]!] })
              )

              assert.lengthOf(bundles, 1)
              assert.deepStrictEqual(
                receipts.map((receipt) =>
                  (receipt as { readonly success: boolean }).success
                ),
                [
                  true,
                  true
                ]
              )
              assert.strictEqual((found as { readonly transactionHash: Hex }).transactionHash, bundles[0])
              assert.strictEqual(
                (sent as { readonly input: Hex }).input.slice(0, 10),
                "0xdbed18e0" // handleAggregatedOps
              )
            })))
      }

      it.effect("an aggregated op and a plain one share a bundle; a refused signature is -32507", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const entryPoint = entryPointAddress("0.7")
            const probes = yield* deployProbes(l1)
            const { accounts } = yield* aggregated(l1, 2)
            const plain = yield* operationFor(l1, probes, {
              action: "",
              entity: "account",
              staked: false,
              expect: "ok"
            }, BigInt(1))
            yield* Effect.flatMap(send(bundler, operation(accounts[0]!, "mine"), entryPoint), (exit) => exit)
            yield* Effect.flatMap(send(bundler, plain, entryPoint), (exit) => exit)
            const refused = rejectionOf(yield* send(bundler, operation(accounts[1]!, "bad"), entryPoint))
            const bundles = yield* bundler.flush

            assert.lengthOf(bundles, 1)
            assert.deepStrictEqual(yield* bundler.dumpMempool(), [])
            assert.strictEqual(refused?.code, -32507)
          })))

      it.effect("full mode traces the aggregator, and refuses an unstaked one (EREP-040)", () =>
        withBundler({ validation: "full" }, (bundler, l1) =>
          Effect.gen(function*() {
            const entryPoint = entryPointAddress("0.7")
            const staked = yield* aggregated(l1, 1, entryPoint)
            const unstaked = yield* aggregated(l1, 1)
            const report = yield* DevBundler.validate(bundler, operation(staked.accounts[0]!, "mine"), { entryPoint })
            const admitted = yield* send(bundler, operation(staked.accounts[0]!, "mine"), entryPoint)
            const refused = rejectionOf(yield* send(bundler, operation(unstaked.accounts[0]!, "mine"), entryPoint))

            assert.deepStrictEqual(report.violations, [])
            assert.deepInclude(report.entities[1], { role: "aggregator", staked: true })
            assert.isTrue(Exit.isSuccess(admitted))
            assert.strictEqual(refused?.code, -32502)
            assert.include(refused?.reason, "(EREP-040)")
            assert.lengthOf(yield* bundler.flush, 1)
          })))
    }
  )
})
