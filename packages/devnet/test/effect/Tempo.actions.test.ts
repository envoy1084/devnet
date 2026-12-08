import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Snapshot from "devnet/effect/Snapshot"
import { send } from "devnet/viem"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { type Address, type Client, erc20Abi } from "viem"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "../anvil.test-utils.ts"

const pathUsd = "0x20c0000000000000000000000000000000000000"
const recipient = "0x00000000000000000000000000000000000000ab"

class Local extends Devnet.make("tempo-actions").add({ pay: Chain.tempo() }) {}

const payChain = Devnet.chain(Local, "pay")
type Pay = Effect.Success<typeof payChain>

const isolated = <A, E, R>(body: (pay: Pay) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    const pay = yield* payChain
    yield* Effect.acquireRelease(
      Effect.orDie(Snapshot.take(Local)),
      (snapshot) => Effect.orDie(Snapshot.revert(Local, snapshot))
    )
    return yield* body(pay)
  }))

const balanceOf = (client: Client, token: Address, holder: Address) =>
  (client as unknown as { readContract: (parameters: unknown) => Promise<bigint> }).readContract({
    address: token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [holder]
  })

let label = 0x7e00
const freshAccount = () => privateKeyToAccount(`0x${(label++).toString(16).padStart(64, "0")}`)

describe("Tempo actions", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("funds fee tokens without a transaction: added to, or set exactly", () =>
        isolated((pay) =>
          pay.use(async (client) => {
            const holder = freshAccount().address
            const block = await client.getBlockNumber()
            const first = await client.devnet.tempo.fundFeeToken({ to: holder, amount: BigInt(10_000_000) })
            const second = await client.devnet.tempo.fundFeeToken({ to: holder, amount: BigInt(5) })
            await client.devnet.tempo.setFeeTokenBalance({ address: recipient, amount: BigInt(42) })

            assert.deepStrictEqual(first, { token: pathUsd, balance: BigInt(10_000_000) })
            assert.strictEqual(second.balance, BigInt(10_000_005))
            assert.strictEqual(await balanceOf(client, pathUsd, holder), BigInt(10_000_005))
            assert.strictEqual(await balanceOf(client, pathUsd, recipient), BigInt(42))
            assert.strictEqual(await client.getBlockNumber(), block)
          })
        ))

      it.effect("funds a token createToken made", () =>
        isolated((pay) =>
          pay.use(async (client) => {
            const admin = client.account!.address
            const token = await client.devnet.tempo.createToken({
              address: "0x20c0000000000000000000000000000000000abc",
              name: "Devnet Dollar",
              symbol: "DUSD",
              currency: "USD",
              quoteToken: pathUsd,
              admin
            })
            const holder = freshAccount().address
            const funded = await client.devnet.tempo.fundFeeToken({ to: holder, amount: BigInt(7), token })

            assert.strictEqual(funded.balance, BigInt(7))
            assert.strictEqual(await balanceOf(client, token, holder), BigInt(7))
          })
        ))

      it.effect("sponsors client-side with setFeePayer, and hands back to the node with null", () =>
        isolated((pay) =>
          pay.use(async (client) => {
            const sponsor = privateKeyToAccount(
              `0x${"59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"}`
            )
            const broke = freshAccount()
            client.devnet.tempo.setFeePayer({ account: sponsor })
            const sponsored = await send(client, { account: broke, to: recipient, value: BigInt(0) })
            client.devnet.tempo.setFeePayer({ account: null })
            const unsponsored = await send(client, { account: broke, to: recipient, value: BigInt(0) }).then(
              () => undefined,
              (error: unknown) => error
            )

            assert.strictEqual(
              (sponsored.receipt as { readonly feePayer?: string }).feePayer?.toLowerCase(),
              sponsor.address.toLowerCase()
            )
            assert.instanceOf(unsponsored, Error)
            assert.isUndefined(client.devnet.tempo.getFeePayer())
          })
        ))

      it.effect("schedules a new development consensus identity", () =>
        isolated((pay) =>
          pay.use(async (client) => {
            const before = await client.devnet.tempo.consensusIdentity()
            const scheduled = await client.devnet.tempo.rotateConsensusIdentity()

            assert.notDeepEqual(scheduled, before)
          })
        ))
    }
  )
})
