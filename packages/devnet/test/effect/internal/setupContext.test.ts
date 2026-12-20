import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { keccak256 } from "viem"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { create2Factory, create2FactoryCode } from "devnet/effect/internal/deployer"
import { ensureCreate2Factory, make, toPromiseContext } from "devnet/effect/internal/setupContext"

import { anvilServices } from "../../anvil.test-utils.ts"
import { outerAbi, outerBytecode } from "../../fixtures/contracts/revert.ts"
import { tokenAbi, tokenBytecode } from "../../fixtures/contracts/token.ts"

class Local extends Devnet.make("context").add({ l1: Chain.ethereum() }) {}
class Bare extends Devnet.make("bare").add({
  l1: Chain.ethereum({ anvil: { evm: { disableCreate2Deployer: true } } })
}) {}

const contextOn = (handle: Chain.Handle, module: string) =>
  make({
    module,
    handle,
    chain: { name: handle.name, chainId: handle.chainId, family: handle.family, forked: false },
    interval: 1,
    modules: {},
    ensureFactory: ensureCreate2Factory(handle)
  })

// Every test runs between a snapshot and a revert of l1.
const isolated = <A, E, R>(body: (l1: Chain.Handle) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* Devnet.chain(Local, "l1")
    yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
    return yield* body(l1)
  }))

const codeOf = (handle: Chain.Handle, address: `0x${string}`) => handle.use((client) => client.getCode({ address }))

describe("setupContext", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("deploys with CREATE2 at an address only the module and label decide", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { context } = yield* contextOn(l1, "tokens")
            const token = yield* context.deploy({ label: "USDC", abi: tokenAbi, bytecode: tokenBytecode })

            assert.strictEqual(token.address, "0x9da78aa147e4025eE27296b4155fc04C99D1292F")
            assert.strictEqual(token.label, "USDC")
            assert.strictEqual(token.codeHash, keccak256((yield* codeOf(l1, token.address))!))

            // Another module deploying first does not move it.
            const { context: other } = yield* contextOn(l1, "other")
            const otherToken = yield* other.deploy({ label: "USDC", abi: tokenAbi, bytecode: tokenBytecode })
            assert.notStrictEqual(otherToken.address, token.address)
          })
        ))

      it.effect("deploys with CREATE from the module's deployer for salt none", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { context } = yield* contextOn(l1, "plain")
            const token = yield* context.deploy({ label: "T", abi: tokenAbi, bytecode: tokenBytecode, salt: "none" })

            assert.strictEqual(token.address, "0xF5611DE8074590Dd0D612f5094EC8943Ca1D6E6D")
          })
        ))

      it.effect("deploys with CREATE from the given account for salt none", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { context } = yield* contextOn(l1, "plain")
            const owner = yield* context.accounts.derive("owner")
            const token = yield* context.deploy({
              label: "T",
              abi: tokenAbi,
              bytecode: tokenBytecode,
              salt: "none",
              account: owner
            })

            // The CREATE address of 0x3920…fA4a at nonce 0.
            assert.strictEqual(token.address, "0x2e8F08C3980cC9d2f682515c4F6DDC482DBE35bB")
            assert.isDefined(yield* codeOf(l1, token.address))
          })
        ))

      it.effect("refuses a CREATE2 deploy where code already is", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { context } = yield* contextOn(l1, "twice")
            yield* context.deploy({ label: "T", abi: tokenAbi, bytecode: tokenBytecode })
            const error = yield* Effect.flip(context.deploy({ label: "T", abi: tokenAbi, bytecode: tokenBytecode }))

            assert.strictEqual(error.reason._tag, "DeployFailed")
          })
        ))

      it.effect("serialises concurrent writes from one sender", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { context } = yield* contextOn(l1, "writes")
            const token = yield* context.deploy({ label: "T", abi: tokenAbi, bytecode: tokenBytecode })
            const services = yield* Effect.context<never>()
            const promises = toPromiseContext(context, services, new AbortController().signal, "writes")

            const receipts = yield* Effect.promise(() =>
              Promise.all(
                Array.from({ length: 5 }, (_, index) =>
                  promises.write(token, "approve", [l1.accounts[index]!.address, BigInt(index)]))
              )
            )
            assert.deepStrictEqual(
              receipts.map((sent) =>
                sent.receipt.status
              ),
              Array(5).fill("success")
            )
          })
        ))

      it.effect("fails a reverting write with the decoded revert", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { context } = yield* contextOn(l1, "reverts")
            const outer = yield* context.deploy({ label: "outer", abi: outerAbi, bytecode: outerBytecode })
            const error = yield* Effect.flip(context.write(outer, "callDeny", [BigInt(7)]))

            assert.strictEqual(error.reason._tag, "ContractReverted")
            assert.include(error.message, "0x2bbdbc26")
          })
        ))

      it.effect("etches code and adopts it; adopting an empty address fails", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { context } = yield* contextOn(l1, "etch")
            const address = "0x00000000000000000000000000000000000c0de0"
            const etched = yield* context.etch({ label: "weth", abi: tokenAbi, address, code: "0x60016001" })
            const adopted = yield* context.at({ label: "again", abi: tokenAbi, address })
            const error = yield* Effect.flip(
              context.at({ label: "none", abi: tokenAbi, address: "0x00000000000000000000000000000000000dead0" })
            )

            assert.strictEqual(etched.codeHash, adopted.codeHash)
            assert.strictEqual(error.reason._tag, "DeployFailed")
          })
        ))

      it.effect("records the artifacts, files and values setup reads", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { context, recorded } = yield* contextOn(l1, "inputs")
            const foundry = yield* context.artifact.foundry({
              contract: "Token",
              out: "packages/devnet/test/fixtures/foundry-out"
            })
            const hardhat = yield* context.artifact.hardhat({
              contract: "Token",
              artifacts: "packages/devnet/test/fixtures/hardhat-artifacts"
            })
            yield* context.input("price", { usd: BigInt(3000) })

            assert.strictEqual(foundry.bytecode, tokenBytecode)
            assert.deepStrictEqual(hardhat.abi, foundry.abi)
            assert.deepStrictEqual(recorded().map((input) => input.kind === "file" ? input.path : input.name), [
              "packages/devnet/test/fixtures/foundry-out/Token.sol/Token.json",
              "packages/devnet/test/fixtures/hardhat-artifacts/contracts/Token.sol/Token.json",
              "price"
            ])
            assert.strictEqual(
              recorded()[2]!.sha256,
              "bd21d1618f38e61e85b7384221453ce0da67483c4436a927ff695d10680044aa"
            )
          })
        ))

      it.effect("fails on an artifact that does not exist", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { context } = yield* contextOn(l1, "missing")
            const error = yield* Effect.flip(context.artifact.foundry({ contract: "Nope", out: "nowhere" }))

            assert.strictEqual(error.reason._tag, "ArtifactInvalid")
          })
        ))

      it.effect("funds derived accounts and keeps them per module and label", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { context } = yield* contextOn(l1, "accounts")
            const alice = yield* context.accounts.derive("alice")
            const again = yield* context.accounts.derive("alice")
            const balance = yield* l1.use((client) => client.getBalance({ address: alice.address }))

            assert.strictEqual(alice.address, again.address)
            assert.strictEqual(balance, BigInt(10) ** BigInt(24))
          })
        ))
    }
  )

  layer(Layer.provideMerge(Devnet.layer(Bare), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("installs the CREATE2 factory on a chain without it", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Bare, "l1")
          assert.strictEqual(yield* codeOf(l1, create2Factory), undefined)

          const { context } = yield* contextOn(l1, "tokens")
          const token = yield* context.deploy({ label: "USDC", abi: tokenAbi, bytecode: tokenBytecode })

          assert.strictEqual(yield* codeOf(l1, create2Factory), create2FactoryCode)
          assert.isDefined(yield* codeOf(l1, token.address))
        }))
    }
  )
})
