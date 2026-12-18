import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import {
  type Address,
  BaseError,
  type Client,
  encodeDeployData,
  encodeFunctionData,
  getContractAddress,
  parseEther,
  parseGwei,
  type PublicClient
} from "viem"
import { entryPoint07Abi, formatUserOperationRequest, toSimple7702SmartAccount } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { saltOf } from "devnet/effect/internal/deployer"
import * as Snapshot from "devnet/effect/Snapshot"
import { aa, entryPointAddresses } from "devnet/modules/aa"
import { singletonPaymaster06Abi } from "devnet/modules/internal/aa/abis"
import { simple7702Account08, simple7702Account09 } from "devnet/modules/internal/aa/data/simple7702"
import { paymasterOwner } from "devnet/modules/internal/aa/paymasterContracts"
import { mockErc20 } from "devnet/modules/internal/tokens/bytecode"
import { tokens } from "devnet/modules/tokens"

import { anvilServices } from "../../anvil.test-utils.ts"
import { simpleAccount, testAccountOperation } from "../../effect/bundler/bundler.test-utils.ts"

// Where the tokens module's USDC lands: its CREATE2 address, which only its module name, label and init code decide.
const usdc = getContractAddress({
  opcode: "CREATE2",
  from: "0x4e59b44847b379578588920ca78fbf26c0b4956c",
  salt: saltOf("tokens", "USDC"),
  bytecode: encodeDeployData({ abi: mockErc20.abi, bytecode: mockErc20.bytecode, args: ["USDC", "USDC", 6] })
})
// 3,000 USDC per ether.
const exchangeRate = BigInt(3_000) * BigInt(10) ** BigInt(6)

class Local extends Devnet.make("aa-paymaster").add({ l1: Chain.ethereum() }).enable(
  tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } }),
  aa({
    chains: ["l1"],
    paymaster: {
      policies: [
        { id: "devnet", sponsor: "always" },
        { id: "strict", sponsor: "never" },
        { id: "once", sponsor: "always", maxOps: 1 }
      ],
      erc20: { tokens: { USDC: { address: usdc, exchangeRate } } }
    }
  })
) {}

const recipient = "0x00000000000000000000000000000000000000cd"
const versions = ["0.6", "0.7", "0.8", "0.9"] as const
const fees = { maxFeePerGas: parseGwei("1"), maxPriorityFeePerGas: parseGwei("1") }
let label = 0xb000
const ownerOf = () => privateKeyToAccount(`0x${(label++).toString(16).padStart(64, "0")}`)

// Each test between a devnet snapshot and its revert: chains, bundler mempool and paymaster policies.
const l1Chain = Devnet.chain(Local, "l1")
type L1 = Effect.Success<typeof l1Chain>

const isolated = <A, E, R>(body: (l1: L1) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* l1Chain
    yield* Effect.acquireRelease(Effect.orDie(Snapshot.take(Local)), (snapshot) =>
      Effect.orDie(Snapshot.revert(Local, snapshot)))
    return yield* body(l1)
  }))

const failureOf = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => error as BaseError)

const depositOf = (client: Client, version: (typeof versions)[number], paymaster: Address) =>
  (client as PublicClient).readContract({
    address: entryPointAddresses[version],
    abi: entryPoint07Abi,
    functionName: "balanceOf",
    args: [paymaster]
  })

describe("aa paymaster", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      for (const version of versions) {
        it.effect(`sponsors a SimpleAccount operation on EntryPoint v${version}, paid from its deposit`, () =>
          isolated((l1) =>
            l1.use(async (client) => {
              const paymaster = l1.aa.paymaster!.addresses[version]!
              const account = await simpleAccount(client, version, ownerOf())
              const bundler = l1.aa.bundler!.client({ account, sponsor: true })
              const hash = await bundler.sendUserOperation({ calls: [{ to: recipient, value: BigInt(0) }], ...fees })
              const receipt = await bundler.getUserOperationReceipt({ hash })

              assert.isTrue(receipt.success)
              assert.strictEqual(receipt.paymaster, paymaster)
              assert.isAbove(Number(receipt.actualGasCost), 0)
              assert.strictEqual(
                (await depositOf(client, version, paymaster)) + receipt.actualGasCost,
                parseEther("1000")
              )
              assert.strictEqual(await client.getBalance({ address: account.address }), BigInt(0))
            })
          ))
      }

      for (const [version, implementation] of [["0.8", simple7702Account08], ["0.9", simple7702Account09]] as const) {
        it.effect(`sponsors an EOA's first Simple7702 operation, with its authorization, on v${version}`, () =>
          isolated((l1) =>
            l1.use(async (client) => {
              const owner = ownerOf()
              const account = await toSimple7702SmartAccount({
                client: client as never,
                owner,
                entryPoint: version,
                implementation: implementation.address
              } as never)
              const bundler = l1.aa.bundler!.client({ account, sponsor: true })
              const hash = await bundler.sendUserOperation({
                calls: [{ to: recipient, value: BigInt(0) }],
                authorization: await owner.signAuthorization({
                  chainId: l1.chainId,
                  contractAddress: implementation.address,
                  nonce: 0
                }),
                ...fees
              })
              const receipt = await bundler.getUserOperationReceipt({ hash })

              assert.isTrue(receipt.success)
              assert.strictEqual(receipt.paymaster, l1.aa.paymaster!.addresses[version])
            })
          ))
      }

      it.effect("takes an ERC-20 token at its quoted rate", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const paymaster = l1.aa.paymaster!.addresses["0.7"]!
            const account = yield* l1.use((client) => simpleAccount(client, "0.7", ownerOf()))
            yield* l1.tokens.fund(account.address, { USDC: BigInt(1_000) * BigInt(10) ** BigInt(6) })
            yield* l1.tokens.approve(account.address, paymaster, { USDC: BigInt(10) ** BigInt(30) })
            const quotes = yield* l1.use(() =>
              l1.aa.paymaster!.client().request({
                method: "pimlico_getTokenQuotes" as never,
                params: [{ tokens: [usdc] }, entryPointAddresses["0.7"], l1.chainId] as never
              })
            )
            const receipt = yield* l1.use(async () => {
              const bundler = l1.aa.bundler!.client({ account, sponsor: { token: usdc } })
              const hash = await bundler.sendUserOperation({ calls: [{ to: recipient, value: BigInt(0) }], ...fees })
              return bundler.getUserOperationReceipt({ hash })
            })
            const { USDC } = yield* l1.tokens.balances(account.address)
            const treasury = yield* l1.tokens.balances(paymasterOwner.address)

            assert.deepInclude((quotes as { readonly quotes: ReadonlyArray<unknown> }).quotes[0], {
              paymaster,
              token: usdc
            })
            assert.isTrue(receipt.success)
            assert.isBelow(Number(USDC), 1_000 * 10 ** 6)
            assert.strictEqual(treasury.USDC, BigInt(1_000) * BigInt(10) ** BigInt(6) - USDC)
          })
        ))

      it.effect("refuses with -32000 and the policy's id when a policy declines", () =>
        isolated((l1) =>
          l1.use(async (client) => {
            const account = await simpleAccount(client, "0.7", ownerOf())
            const error = await failureOf(
              l1.aa.bundler!.client({ account, sponsor: { policy: "strict" } }).sendUserOperation({
                calls: [{ to: recipient, value: BigInt(0) }]
              })
            )

            assert.instanceOf(error, BaseError)
            assert.strictEqual(
              (error.walk((cause) => (cause as { code?: number }).code === -32000) as {
                code?: number
              } | null)?.code,
              -32000
            )
            assert.include(error.message, "strict")
          })
        ))

      it.effect("counts maxOps per isolation scope", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const send = (owner = ownerOf()) =>
            l1.use(async (client) => {
              const account = await simpleAccount(client, "0.7", owner)
              return failureOf(
                l1.aa.bundler!.client({ account, sponsor: { policy: "once" } }).sendUserOperation({
                  calls: [{ to: recipient, value: BigInt(0) }],
                  ...fees
                })
              )
            })
          const snapshot = yield* Snapshot.take(Local)
          const first = yield* send()
          const second = yield* send()
          yield* Snapshot.revert(Local, snapshot)
          const again = yield* send()
          yield* Snapshot.revert(Local, snapshot)

          assert.isUndefined(first)
          assert.include(String(second?.message), "once")
          assert.isUndefined(again)
        }))

      it.effect("enforces maxOps across concurrent signatures", () =>
        isolated((l1) =>
          l1.use(async () => {
            const paymaster = l1.aa.paymaster!.client()
            const sender = ownerOf().address
            const sign = (nonce: bigint) =>
              failureOf(paymaster.getPaymasterData({
                ...testAccountOperation(sender, "0x", { nonce }),
                entryPointAddress: entryPointAddresses["0.7"],
                chainId: l1.chainId,
                context: { sponsorshipPolicyId: "once" }
              }))
            const results = await Promise.all([sign(BigInt(0)), sign(BigInt(1))])
            const failures = results.filter((error) => error !== undefined)

            assert.lengthOf(failures, 1)
            const denied = failures[0]!.walk((cause) =>
              (cause as { data?: { policy?: string } }).data?.policy === "once"
            ) as { code?: number } | null
            assert.strictEqual(denied?.code, -32000)
          })
        ))

      it.effect("forgets a test's setPolicy when the devnet reverts", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const stub = l1.use(async (client) => {
            const account = await simpleAccount(client, "0.7", ownerOf())
            return failureOf(
              l1.aa.bundler!.client({ account, sponsor: true }).prepareUserOperation({
                calls: [{ to: recipient, value: BigInt(0) }],
                ...fees
              })
            )
          })
          const snapshot = yield* Snapshot.take(Local)
          yield* l1.aa.paymaster!.setPolicy({ id: "devnet", sponsor: "never" })
          const during = yield* stub
          yield* Snapshot.revert(Local, snapshot)
          const after = yield* stub

          assert.include(String(during?.message), "devnet")
          assert.isUndefined(after)
        }))

      it.effect("tops a drained deposit up in storage before signing, without a block", () =>
        isolated((l1) =>
          l1.use(async (client) => {
            const paymaster = l1.aa.paymaster!.addresses["0.7"]!
            await client.request({
              method: "anvil_setBalance" as never,
              params: [paymasterOwner.address, "0x8ac7230489e80000"] as never
            })
            const withdrawn = await client.sendTransaction({
              account: paymasterOwner,
              chain: client.chain,
              to: paymaster,
              data: encodeFunctionData({
                abi: singletonPaymaster06Abi,
                functionName: "withdrawTo",
                args: [paymasterOwner.address, parseEther("999")]
              })
            })
            await client.waitForTransactionReceipt({ hash: withdrawn })
            const drained = await depositOf(client, "0.7", paymaster)
            const block = await client.getBlockNumber()
            const account = await simpleAccount(client, "0.7", ownerOf())
            await l1.aa.bundler!.client({ account, sponsor: true }).prepareUserOperation({
              calls: [{ to: recipient, value: BigInt(0) }],
              ...fees
            })

            assert.strictEqual(drained, parseEther("1"))
            assert.strictEqual(await depositOf(client, "0.7", paymaster), parseEther("1000"))
            assert.strictEqual(await client.getBlockNumber(), block)
          })
        ))

      it.effect("answers malformed parameters with -32602 and unknown methods with -32601", () =>
        isolated((l1) =>
          l1.use(async () => {
            const client = l1.aa.paymaster!.client()
            const bad = await failureOf(
              client.request({
                method: "pm_getPaymasterData" as never,
                params: ["x", entryPointAddresses["0.7"]] as never
              })
            )
            const unknown = await failureOf(client.request({ method: "pm_nothing" as never, params: [] as never }))

            assert.strictEqual(
              (bad as unknown as { cause?: { code?: number } }).cause?.code ?? (bad as { code?: number }).code,
              -32602
            )
            assert.include(String(unknown?.message), "pm_nothing")
          })
        ))

      it.effect("returns gas and paymaster fields from pm_sponsorUserOperation that execute", () =>
        isolated((l1) =>
          l1.use(async (client) => {
            const account = await simpleAccount(client, "0.7", ownerOf())
            const bundler = l1.aa.bundler!.client({ account })
            const unsigned: Record<string, unknown> = await bundler.prepareUserOperation({
              calls: [{ to: recipient, value: BigInt(0) }],
              ...fees,
              stateOverride: [{ address: account.address, balance: parseEther("1") }]
            } as never)
            const sponsored = await l1.aa.paymaster!.client().request({
              method: "pm_sponsorUserOperation" as never,
              params: [formatUserOperationRequest(unsigned as never), entryPointAddresses["0.7"]] as never
            }) as Record<string, string>
            const op = {
              ...unsigned,
              ...Object.fromEntries(
                Object.entries(sponsored).map((
                  [key, value]
                ) => [key, key === "paymaster" || key === "paymasterData" ? value : BigInt(value)])
              )
            }
            const hash = await bundler.sendUserOperation(
              { ...op, signature: await account.signUserOperation(op as never) } as never
            )
            const receipt = await bundler.getUserOperationReceipt({ hash })

            assert.isTrue(receipt.success)
            assert.strictEqual(receipt.paymaster, l1.aa.paymaster!.addresses["0.7"])
          })
        ))
    }
  )
})
