import { assert, describe, it, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import { type Address, type Hex, hexToBigInt, parseEther } from "viem"
import { entryPoint06Abi, entryPoint07Abi, entryPoint07Address } from "viem/account-abstraction"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Source from "devnet/effect/Source"
import { aa, entryPointAddresses, senderCreatorAddresses } from "devnet/modules/aa"
import { factoryStakerAbi, singletonPaymaster06Abi } from "devnet/modules/internal/aa/abis"
import { depositOf, depositSlot, topUp } from "devnet/modules/internal/aa/deposits"
import { paymasterSigner } from "devnet/modules/internal/aa/paymasterContracts"

import { anvilServices } from "../../anvil.test-utils.ts"

const everything = aa({
  chains: ["l1"],
  accounts: ["simple", "simple7702", "kernel@3.3", "safe@1.4.1", "safe7579"]
})

class Local extends Devnet.make("aa-install").add({ l1: Chain.ethereum() }).enable(everything) {}

const versions = ["0.6", "0.7", "0.8", "0.9"] as const

describe("aa install", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("installs every selected contract and its constructor's children, with code", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const codes = yield* l1.use((client) =>
            Promise.all(
              Object.entries(l1.aa.addresses).map(async ([id, address]) => [id, await client.getCode({ address })])
            )
          )

          assert.isTrue(Object.values(l1.aa.installed).every((status) => status === "installed"))
          assert.deepStrictEqual(codes.filter(([, code]) => code === undefined).map(([id]) => id), [])
          assert.deepStrictEqual(
            versions.map((version) => l1.aa.entryPoints[version].address),
            versions.map((version) => entryPointAddresses[version])
          )
          assert.deepStrictEqual(
            versions.map((version) => l1.aa.addresses[`entrypoint@${version}/senderCreator`]),
            versions.map((version) => senderCreatorAddresses[version])
          )
          assert.includeMembers(Object.keys(l1.aa.addresses), [
            "kernel@0.3.3",
            "safe-singleton@1.4.1",
            "safe-4337-module@0.6",
            "safe7579-launchpad",
            "simple7702-account@0.9"
          ])
        }))

      it.effect("approves and stakes Kernel's factory on its FactoryStaker", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const staker = l1.aa.addresses["kernel-factory-staker"]!
          const { approved, info } = yield* l1.use(async (client) => ({
            approved: await client.readContract({
              address: staker,
              abi: factoryStakerAbi,
              functionName: "approved",
              args: [l1.aa.addresses["kernel-factory@0.3.3"]!]
            }),
            info: await client.readContract({
              address: entryPoint07Address,
              abi: entryPoint07Abi,
              functionName: "getDepositInfo",
              args: [staker]
            })
          }))

          assert.isTrue(approved)
          assert.isTrue(info.staked)
          assert.strictEqual(info.stake, parseEther("1"))
          assert.strictEqual(info.unstakeDelaySec, 86_400)
        }))

      it.effect("stakes every paymaster on its EntryPoint, as ERC-7562 bundlers in safe mode require", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const infos = yield* l1.use((client) =>
            Promise.all(versions.map((version) =>
              client.readContract({
                address: l1.aa.entryPoints[version].address,
                abi: entryPoint07Abi,
                functionName: "getDepositInfo",
                args: [l1.aa.paymasters[version]!]
              })
            ))
          )

          const stakes = infos.map(({ stake, staked, unstakeDelaySec }) => ({ staked, stake, unstakeDelaySec }))
          const expected = { staked: true, stake: parseEther("1"), unstakeDelaySec: 86_400 }

          assert.deepStrictEqual(stakes, [expected, expected, expected, expected])
        }))

      it.effect("deploys a paymaster per version, signed for by devnet's key, with 1,000 ether deposited", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const states = yield* l1.use((client) =>
            Promise.all(versions.map(async (version) => {
              const address = l1.aa.paymasters[version]!
              return {
                deposit: await client.readContract({
                  address,
                  abi: singletonPaymaster06Abi,
                  functionName: "getDeposit"
                }),
                signer: await client.readContract({
                  address,
                  abi: singletonPaymaster06Abi,
                  functionName: "signers",
                  args: [paymasterSigner.address]
                }),
                balance: await client.readContract({
                  address: entryPointAddresses[version],
                  abi: entryPoint06Abi,
                  functionName: "balanceOf",
                  args: [address]
                })
              }
            }))
          )

          const expected = { deposit: parseEther("1000"), signer: true, balance: parseEther("1000") }

          assert.deepStrictEqual(states, [expected, expected, expected, expected])
          assert.strictEqual(new Set(Object.values(l1.aa.paymasters)).size, 4)
        }))

      it.effect("reads and raises deposits in storage on every version, without a block", () =>
        Effect.scoped(Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
          const results = yield* Effect.forEach(versions, (version) => {
            const entryPoint = entryPointAddresses[version] as Address
            const paymaster = l1.aa.paymasters[version]!
            return l1.use(async (client) => {
              const block = await client.getBlockNumber()
              const before = await client.getBalance({ address: entryPoint })
              const added = await topUp(client, { entryPoint, version, account: paymaster, amount: parseEther("1500") })
              const word = await client.request({
                method: "eth_getStorageAt" as never,
                params: [entryPoint, depositSlot(paymaster), "latest"] as never
              }) as Hex
              return {
                added,
                stored: depositOf(version, hexToBigInt(word)),
                deposit: await client.readContract({
                  address: entryPoint,
                  abi: entryPoint06Abi,
                  functionName: "balanceOf",
                  args: [paymaster]
                }),
                raised: (await client.getBalance({ address: entryPoint })) - before,
                mined: (await client.getBlockNumber()) - block
              }
            })
          })
          const expected = {
            added: parseEther("500"),
            stored: parseEther("1500"),
            deposit: parseEther("1500"),
            raised: parseEther("500"),
            mined: BigInt(0)
          }

          assert.deepStrictEqual(results, [expected, expected, expected, expected])
        })))

      it.effect("installs nothing on a fork of a chain that has everything", () =>
        Effect.scoped(Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const head = yield* l1.use((client) => client.getBlockNumber())
          class Forked extends Devnet.make("aa-install-fork").add({
            l1: Chain.ethereum({ source: Source.fork({ url: Redacted.make(l1.rpcUrl), blockNumber: head }) })
          }).enable(everything) {}
          const context = yield* Layer.build(Devnet.layer(Forked))
          const forked = yield* Effect.provideContext(Devnet.chain(Forked, "l1"), context)

          assert.isTrue(Object.values(forked.aa.installed).every((status) => status === "existing"))
          assert.strictEqual(yield* forked.use((client) => client.getBlockNumber()), head)
        })))
    }
  )

  it("rejects an account no selected EntryPoint serves", () => {
    assert.throws(
      // A declaration built at run time, which the types cannot check.
      () => aa({ chains: ["l1"], entryPoints: ["0.6"], accounts: ["kernel@3.3"] } as never),
      "aa: \"kernel@3.3\" requires EntryPoint \"0.7\""
    )
    assert.throws(
      () => aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple7702"] } as never),
      "aa: \"simple7702\" requires EntryPoint \"0.8\" or \"0.9\""
    )
  })
})
