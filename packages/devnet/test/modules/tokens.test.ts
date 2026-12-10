import { assert, describe, it, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { getContractAddress, type Hex, hexToBigInt, parseSignature } from "viem"
import { privateKeyToAccount } from "viem/accounts"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { create2Factory, saltOf } from "devnet/effect/internal/deployer"
import * as SetupModule from "devnet/effect/SetupModule"
import { balanceSlot, totalSupplySlot } from "devnet/modules/internal/tokens/slots"
import { tokens } from "devnet/modules/tokens"

import { anvilServices } from "../anvil.test-utils.ts"
import { tokenAbi, tokenBytecode } from "../fixtures/contracts/token.ts"

// An existing token (the Token fixture) for `tokens` to adopt, at an address known before the devnet starts.
const legacyAddress = getContractAddress({
  opcode: "CREATE2",
  from: create2Factory,
  salt: saltOf("legacy", "LEGACY"),
  bytecode: tokenBytecode
})
const legacy = SetupModule.make({
  name: "legacy",
  chains: ["app"],
  setup: (ctx) =>
    Effect.map(ctx.deploy({ label: "LEGACY", abi: tokenAbi, bytecode: tokenBytecode }), (LEGACY) => ({ LEGACY }))
})

const declared = {
  USDC: { decimals: 6 },
  DAI: { decimals: 18, name: "Dai Stablecoin" }
} as const

class Local extends Devnet.make("tokens").add({ l1: Chain.ethereum(), app: Chain.ethereum() }).enable(
  tokens({ chains: ["l1"], tokens: declared }),
  legacy,
  tokens({ chains: ["app"], tokens: { ...declared, OLD: { address: legacyAddress, decimals: 18 } } }).as("appTokens")
) {}

const alice = "0x00000000000000000000000000000000000a11ce"
const bob = "0x0000000000000000000000000000000000000b0b"

// Runs `body` between a snapshot and a revert of l1 (or app).
const onL1 = <A, E, R>(body: (l1: Effect.Success<typeof l1Handle>) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* l1Handle
    yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
    return yield* body(l1)
  }))
const onApp = <A, E, R>(body: (app: Effect.Success<typeof appHandle>) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    const app = yield* appHandle
    yield* Effect.acquireRelease(Effect.orDie(app.snapshot), (snapshot) => Effect.orDie(app.revert(snapshot)))
    return yield* body(app)
  }))
const l1Handle = Effect.service(Devnet.chain(Local, "l1"))
const appHandle = Effect.service(Devnet.chain(Local, "app"))

const storage = (chain: Chain.Handle, token: Hex, slot: Hex) =>
  Effect.map(chain.use((client) => client.getStorageAt({ address: token, slot })), (value) => hexToBigInt(value!))

describe("tokens", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("deploys mocks with their names and decimals, as labelled contracts", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const app = yield* Devnet.chain(Local, "app")

          // The salt is the module's name and the key: the same instance gives the same address on every chain.
          assert.notStrictEqual(l1.tokens.USDC.address, app.appTokens.USDC.address)
          assert.strictEqual(yield* l1.use(() => l1.tokens.DAI.read.name()), "Dai Stablecoin")
          assert.strictEqual(yield* l1.use(() => l1.tokens.USDC.read.decimals()), 6)
          assert.strictEqual(l1.contracts.USDC, l1.tokens.USDC)
        }))

      it.effect("funds exact balances without a block and keeps totalSupply the sum of balances", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            const { tokens: usdc } = { tokens: l1.tokens }
            const before = yield* l1.use((client) => client.getBlockNumber())

            yield* usdc.fund(alice, { USDC: BigInt(100) })
            yield* usdc.fund(bob, { USDC: BigInt(50), DAI: BigInt(7) })
            yield* usdc.fund(alice, { USDC: BigInt(30) })

            assert.deepStrictEqual(yield* usdc.balances(alice), { USDC: BigInt(30), DAI: BigInt(0) })
            assert.strictEqual(yield* l1.use(() => l1.tokens.USDC.read.totalSupply()), BigInt(80))
            assert.strictEqual(yield* l1.use((client) => client.getBlockNumber()), before)
          })
        ))

      it.effect("keeps totalSupply consistent under concurrent funding", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            // 10 holders, each funded twice at once: funding sets a balance, so the supply is 10 × 5.
            const holders = Array.from(
              { length: 20 },
              (_, index) => privateKeyToAccount(`0x${"1".padStart(64, String(index % 10))}`).address
            )
            yield* Effect.forEach(holders, (holder) => l1.tokens.fund(holder, { USDC: BigInt(5) }), {
              concurrency: "unbounded"
            })

            assert.strictEqual(yield* l1.use(() => l1.tokens.USDC.read.totalSupply()), BigInt(50))
          })
        ))

      it.effect("uses Solady's balance slot, as a real mint writes it", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            yield* l1.tokens.mint(alice, { USDC: BigInt(12) })

            assert.strictEqual(yield* storage(l1, l1.tokens.USDC.address, balanceSlot(alice)), BigInt(12))
            assert.strictEqual(yield* storage(l1, l1.tokens.USDC.address, totalSupplySlot), BigInt(12))
          })
        ))

      it.effect("sets allowances without a transaction", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            yield* l1.tokens.approve(alice, bob, { DAI: BigInt(9) })
            assert.strictEqual(yield* l1.use(() => l1.tokens.DAI.read.allowance([alice, bob])), BigInt(9))
          })
        ))

      it.effect("transfers from an address with no ether and gives its balance back", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            yield* l1.tokens.fund(alice, { USDC: BigInt(10) })
            yield* l1.tokens.transfer(alice, bob, { USDC: BigInt(4) })

            assert.deepStrictEqual(yield* l1.tokens.balances(bob), { USDC: BigInt(4), DAI: BigInt(0) })
            assert.strictEqual(yield* l1.use((client) => client.getBalance({ address: alice })), BigInt(0))
          })
        ))

      it.effect("accepts an EIP-2612 permit", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            const owner = l1.accounts[5]!
            const deadline = BigInt(2) ** BigInt(40)
            const signature = yield* Effect.promise(() =>
              owner.signTypedData({
                domain: { name: "USDC", version: "1", chainId: l1.chainId, verifyingContract: l1.tokens.USDC.address },
                types: {
                  Permit: [
                    { name: "owner", type: "address" },
                    { name: "spender", type: "address" },
                    { name: "value", type: "uint256" },
                    { name: "nonce", type: "uint256" },
                    { name: "deadline", type: "uint256" }
                  ]
                },
                primaryType: "Permit",
                message: { owner: owner.address, spender: bob, value: BigInt(3), nonce: BigInt(0), deadline }
              })
            )
            const { r, s, v } = parseSignature(signature)
            yield* l1.use(async (client) =>
              client.waitForTransactionReceipt({
                hash: await l1.tokens.USDC.write.permit([owner.address, bob, BigInt(3), deadline, Number(v), r, s])
              })
            )

            assert.strictEqual(yield* l1.use(() => l1.tokens.USDC.read.allowance([owner.address, bob])), BigInt(3))
          })
        ))

      it.effect("funds an adopted token through devnet's funding strategies", () =>
        onApp((app) =>
          Effect.gen(function*() {
            yield* app.appTokens.fund(alice, { OLD: BigInt(77) })
            yield* app.appTokens.mint(alice, { OLD: BigInt(3) })

            assert.strictEqual(app.appTokens.OLD.address, legacyAddress)
            assert.strictEqual((yield* app.appTokens.balances(alice)).OLD, BigInt(80))
          })
        ))

      it.effect("converts decimal amounts with each token's decimals", () =>
        Effect.gen(function*() {
          const app = yield* Devnet.chain(Local, "app")

          assert.strictEqual(yield* app.appTokens.units("USDC", "1.5"), BigInt(1_500_000))
          assert.strictEqual(app.appTokens.decimals.OLD, 18)
        }))
    }
  )

  it("refuses a token named like a helper", () => {
    assert.throws(() => tokens({ chains: ["l1"], tokens: { fund: { decimals: 6 } } }), /token named "fund"/)
  })

  it.live("keeps addresses when another module comes first", () =>
    Effect.gen(function*() {
      class Reordered extends Devnet.make("tokens-order").add({ l1: Chain.ethereum() }).enable(
        legacy.on("l1"),
        tokens({ chains: ["l1"], tokens: declared })
      ) {}
      const address = yield* Effect.scoped(Effect.gen(function*() {
        const context = yield* Layer.build(Devnet.layer(Reordered))
        return (yield* Effect.provideContext(Devnet.chain(Reordered, "l1"), context)).tokens.USDC.address
      })).pipe(Effect.provide(anvilServices))

      const expected = yield* Effect.scoped(Effect.gen(function*() {
        const context = yield* Layer.build(Devnet.layer(Local))
        return (yield* Effect.provideContext(Devnet.chain(Local, "l1"), context)).tokens.USDC.address
      })).pipe(Effect.provide(anvilServices))

      assert.strictEqual(address, expected)
    }))
})
