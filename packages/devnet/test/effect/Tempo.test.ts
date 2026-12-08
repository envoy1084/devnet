import { assert, describe, layer } from "@effect/vitest"
import * as Accounts from "devnet/effect/Accounts"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Snapshot from "devnet/effect/Snapshot"
import * as Tempo from "devnet/effect/Tempo"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { type Address, type Client, erc20Abi } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { Actions } from "viem/tempo"

import { anvilServices } from "../anvil.test-utils.ts"

const pathUsd = "0x20c0000000000000000000000000000000000000"
const alphaUsd = "0x20c0000000000000000000000000000000000001"

class Local extends Devnet.make("tempo-module").add({ pay: Chain.tempo(), l1: Chain.ethereum() }) {}

const sponsorA = privateKeyToAccount(`0x${"a1".padStart(64, "0")}`)
const sponsorB = privateKeyToAccount(`0x${"b2".padStart(64, "0")}`)

const read = <A>(client: Client, parameters: Readonly<Record<string, unknown>>) =>
  (client as unknown as { readContract: (parameters: unknown) => Promise<A> }).readContract(parameters)

const balanceOf = (client: Client, token: Address, holder: Address) =>
  read<bigint>(client, { address: token, abi: erc20Abi, functionName: "balanceOf", args: [holder] })

const userToken = (client: Client, account: Address) =>
  (client as unknown as {
    fee: { getUserToken: (parameters: unknown) => Promise<{ readonly address: Address } | null> }
  })
    .fee.getUserToken({ account })

const isolated = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    yield* Effect.acquireRelease(
      Effect.orDie(Snapshot.take(Local)),
      (snapshot) => Effect.orDie(Snapshot.revert(Local, snapshot))
    )
    return yield* body
  }))

describe("Tempo", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("funds, sets and switches fee tokens, data-first and data-last", () =>
        isolated(Effect.gen(function*() {
          const pay = yield* Devnet.chain(Local, "pay")
          const holder = privateKeyToAccount(`0x${"c3".padStart(64, "0")}`).address
          const funded = yield* Tempo.fundFeeToken(pay, { to: holder, amount: BigInt(3) })
          yield* Tempo.fundFeeToken({ to: holder, amount: BigInt(4) })(pay)
          yield* Tempo.setFeeTokenBalance(pay, { address: holder, amount: BigInt(9), token: alphaUsd })
          yield* Tempo.setFeeToken(pay, { account: holder, token: alphaUsd })
          const balances = yield* pay.use((client) =>
            Promise.all([balanceOf(client, pathUsd, holder), balanceOf(client, alphaUsd, holder)])
          )
          const token = yield* pay.use((client) => userToken(client, holder))

          assert.deepStrictEqual(funded, { token: pathUsd, balance: BigInt(3) })
          assert.deepStrictEqual(balances, [BigInt(7), BigInt(9)])
          assert.strictEqual(token?.address.toLowerCase(), alphaUsd)
        })))

      it.effect("creates tokens and schedules consensus identities", () =>
        isolated(Effect.gen(function*() {
          const pay = yield* Devnet.chain(Local, "pay")
          const token = yield* Tempo.createToken(pay, {
            address: "0x20c0000000000000000000000000000000000def",
            name: "Module Dollar",
            symbol: "MUSD",
            currency: "USD",
            quoteToken: pathUsd,
            admin: pay.accounts[0]!.address
          })
          const before = yield* Tempo.consensusIdentity(pay)
          const scheduled = yield* pay.tempo.rotateConsensusIdentity
          const symbol = yield* pay.use((client) =>
            read<string>(client, { address: token, abi: erc20Abi, functionName: "symbol" })
          )

          assert.strictEqual(symbol, "MUSD")
          assert.notDeepEqual(scheduled, before)
        })))

      it.effect("sets validator fee tokens and fee AMM liquidity, data-first and data-last", () =>
        isolated(Effect.gen(function*() {
          const pay = yield* Devnet.chain(Local, "pay")
          const validator = privateKeyToAccount(`0x${"d4".padStart(64, "0")}`).address
          const pool = pay.use((client) =>
            Actions.amm.getPool(client, { userToken: alphaUsd, validatorToken: pathUsd })
          )
          const before = yield* pool
          yield* Tempo.setValidatorFeeToken(pay, { validator, token: alphaUsd })
          yield* Tempo.setFeeAmmLiquidity({ userToken: alphaUsd, validatorToken: pathUsd, amount: BigInt(5_000_000) })(
            pay
          )
          const token = yield* pay.use((client) => Actions.fee.getValidatorToken(client, { validator }))
          const after = yield* pool

          assert.strictEqual(token?.address.toLowerCase(), alphaUsd)
          assert.strictEqual(after.reserveValidatorToken - before.reserveValidatorToken, BigInt(5_000_000))
        })))

      it.effect("returns the finalization certificate of the latest block and of a height", () =>
        isolated(Effect.gen(function*() {
          const pay = yield* Devnet.chain(Local, "pay")
          yield* pay.mine()
          const height = yield* pay.use((client) => client.getBlockNumber())
          const latest = yield* Tempo.getFinalization(pay)
          const atHeight = yield* pay.tempo.getFinalization({ height })

          assert.property(latest, "certificate")
          assert.deepStrictEqual(atHeight, latest)
        })))

      it.effect("classifies a raw transaction into its lane", () =>
        Effect.gen(function*() {
          const pay = yield* Devnet.chain(Local, "pay")
          const sender = privateKeyToAccount(`0x${"e5".padStart(64, "0")}`)
          const serializedTransaction = yield* Effect.promise(() =>
            sender.signTransaction({
              chainId: pay.chainId,
              type: "eip1559",
              to: sender.address,
              nonce: 0,
              gas: BigInt(21_000),
              maxFeePerGas: BigInt(1),
              maxPriorityFeePerGas: BigInt(1)
            })
          )
          const classification = yield* Tempo.classifyTransaction(pay, { serializedTransaction })

          assert.deepStrictEqual(classification, { lane: "general", payment: false, reason: "not_payment_lane" })
        }))

      it.effect("restores the previous sponsor when a withFeePayer scope closes", () =>
        Effect.gen(function*() {
          const pay = yield* Devnet.chain(Local, "pay")
          const seen = yield* Effect.scoped(Effect.gen(function*() {
            yield* Tempo.withFeePayer(pay, sponsorA)
            const outer = yield* Tempo.feePayer(pay)
            const inner = yield* Effect.scoped(Effect.gen(function*() {
              const { previous } = yield* pay.tempo.withFeePayer(sponsorB)
              assert.strictEqual(previous?.address, sponsorA.address)
              return yield* pay.tempo.feePayer
            }))
            return [outer, inner, yield* Tempo.feePayer(pay)]
          }))

          assert.deepStrictEqual(seen.map((account) => account?.address), [
            sponsorA.address,
            sponsorB.address,
            sponsorA.address
          ])
          assert.isUndefined(yield* Tempo.feePayer(pay))
        }))

      it.effect("reverts the sponsor with the devnet", () =>
        Effect.scoped(Effect.gen(function*() {
          const pay = yield* Devnet.chain(Local, "pay")
          yield* Tempo.withFeePayer(pay, sponsorA)
          const snapshot = yield* Snapshot.take(Local)
          pay.transport.feePayer.current = sponsorB
          yield* Snapshot.revert(Local, snapshot)

          assert.strictEqual((yield* Tempo.feePayer(pay))?.address, sponsorA.address)
        })))

      it.effect("gives derived accounts the fee token on Tempo chains, and ether elsewhere", () =>
        isolated(Effect.gen(function*() {
          const account = yield* Accounts.derive(Local, "tempo: funded")
          const pay = yield* Devnet.chain(Local, "pay")
          const l1 = yield* Devnet.chain(Local, "l1")
          const feeTokens = yield* pay.use((client) => balanceOf(client, pathUsd, account.address))
          const ether = yield* l1.use((client) => client.getBalance({ address: account.address }))

          assert.strictEqual(feeTokens, BigInt(100_000_000))
          assert.strictEqual(ether, BigInt(10) ** BigInt(20))
        })))

      it.effect("fails Unsupported on a chain of another family", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const exit = yield* Effect.exit(Tempo.consensusIdentity(l1 as unknown as Tempo.TempoChain))

          assert.isTrue(Exit.isFailure(exit))
          assert.strictEqual(
            Exit.isFailure(exit) ?
              (exit.cause.reasons[0] as { error?: { reason?: { _tag?: string } } }).error?.reason
                ?._tag :
              undefined,
            "Unsupported"
          )
        }))
    }
  )
})
