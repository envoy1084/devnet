import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { type Client, concat, parseEther, type PublicClient } from "viem"
import { createBundlerClient, toSimple7702SmartAccount } from "viem/account-abstraction"
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts"

import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import { simple7702Account08, simple7702Account09 } from "devnet/modules/internal/aa/data/simple7702"

import { anvilServices } from "../anvil.test-utils.ts"
import { aaContracts } from "./bundler/bundler.test-utils.ts"

class Local extends Devnet.make("bundler-7702").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const implementations = { "0.8": simple7702Account08.address, "0.9": simple7702Account09.address } as const
const recipient = "0x00000000000000000000000000000000000000dd"
const ownerOf = (label: number) => privateKeyToAccount(`0x${label.toString(16).padStart(64, "0")}`)

const withBundler = <A, E, R>(
  options: Omit<DevBundler.Options, "rpc">,
  body: (bundler: DevBundler.Service, l1: Chain.Handle) => Effect.Effect<A, E, R>
) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* Devnet.chain(Local, "l1")
    yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
    return yield* body(yield* DevBundler.make({ rpc: l1, ...options }), l1)
  }))

// An EOA that becomes a Simple7702 account, funded so it pays its own prefund.
const delegated = async (client: Client, version: "0.8" | "0.9", owner: PrivateKeyAccount) => {
  await client.request({ method: "anvil_setBalance" as never, params: [owner.address, "0x8ac7230489e80000"] as never })
  return toSimple7702SmartAccount({
    client: client as PublicClient,
    owner,
    entryPoint: version,
    implementation: implementations[version]
  } as never)
}

const authorization = async (client: Client, owner: PrivateKeyAccount, version: "0.8" | "0.9") =>
  owner.signAuthorization({
    chainId: client.chain!.id,
    contractAddress: implementations[version],
    nonce: Number(await (client as PublicClient).getTransactionCount({ address: owner.address }))
  })

describe("DevBundler EIP-7702", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      for (const [index, version] of (["0.8", "0.9"] as const).entries()) {
        it.effect(`delegates an EOA with its first op and sends the next without an authorization on v${version}`, () =>
          withBundler({}, (bundler, l1) =>
            Effect.gen(function*() {
              const result = yield* l1.use(async (client) => {
                const owner = ownerOf(0x7700 + index)
                const account = await delegated(client, version, owner)
                const bundlerClient = createBundlerClient({ client, account, transport: bundler.transport })
                const first = await bundlerClient.sendUserOperation({
                  calls: [{ to: recipient, value: parseEther("0.1") }],
                  authorization: await authorization(client, owner, version)
                })
                const code = await client.getCode({ address: owner.address })
                const second = await bundlerClient.sendUserOperation({
                  calls: [{ to: recipient, value: parseEther("0.2") }]
                })
                return {
                  receipts: await Promise.all(
                    [first, second].map((hash) => bundlerClient.getUserOperationReceipt({ hash }))
                  ),
                  code,
                  balance: await client.getBalance({ address: recipient })
                }
              })

              assert.strictEqual(
                result.code,
                concat(["0xef0100", implementations[version].toLowerCase() as `0x${string}`])
              )
              assert.isTrue(result.receipts.every((receipt) => receipt.success))
              assert.strictEqual(result.balance, parseEther("0.3"))
            })))
      }

      it.effect("bundles two EOAs' first ops, with both authorizations, in one transaction", () =>
        withBundler({ bundling: "manual" }, (bundler, l1) =>
          Effect.gen(function*() {
            const hashes = yield* l1.use((client) =>
              Promise.all([0x7710, 0x7711].map(async (label) => {
                const owner = ownerOf(label)
                const account = await delegated(client, "0.8", owner)
                const bundlerClient = createBundlerClient({ client, account, transport: bundler.transport })
                return bundlerClient.sendUserOperation({
                  calls: [{ to: recipient, value: BigInt(1) }],
                  authorization: await authorization(client, owner, "0.8")
                })
              }))
            )
            const bundles = yield* bundler.flush
            const receipts = yield* Effect.forEach(hashes, (hash) =>
              bundler.request({ method: "eth_getUserOperationReceipt", params: [hash] }))

            assert.strictEqual(bundles.length, 1)
            assert.isTrue(receipts.every((receipt) =>
              (receipt as { readonly success: boolean }).success
            ))
          })))

      it.effect("rejects an op whose authorization another key signed with the EntryPoint's reason", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const error = yield* l1.use(async (client) => {
              const owner = ownerOf(0x7720)
              const account = await delegated(client, "0.8", owner)
              const bundlerClient = createBundlerClient({ client, account, transport: bundler.transport })
              const forged = await authorization(client, ownerOf(0x7721), "0.8")
              return bundlerClient
                .sendUserOperation({ calls: [{ to: recipient, value: BigInt(1) }], authorization: forged })
                .then(() => undefined, (cause: unknown) => cause)
            })

            assert.instanceOf(error, Error)
            assert.match(String((error as Error).message), /AA|signature|code|delegat/i)
            assert.notMatch(String((error as Error).message), /internal error/i)
          })))
    }
  )
})
