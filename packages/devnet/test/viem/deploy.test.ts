import { assert, describe, it, layer } from "@effect/vitest"
import { loadFoundryArtifact } from "devnet/artifacts"
import { use } from "devnet/effect/internal/chainUse"
import * as Verbs from "devnet/effect/internal/chainVerbs"
import {
  createDevnetClient,
  deployArtifact,
  DeployError,
  deterministicDeploy,
  devnetTransport,
  etchArtifact,
  getAbiRegistry,
  label,
  localChain,
  makeTransportHandle,
  parseArtifact,
  predictAddress,
  TransactionRevertedError
} from "devnet/viem"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as Path from "node:path"
import { keccak256, toHex } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { foundry } from "viem/chains"

import { anvilServices, startAnvil } from "../anvil.test-utils.ts"
import { counterAbi, counterBytecode } from "../fixtures/contracts/counter.ts"
import { isolated, TestChain } from "./chain.test-utils.ts"

const artifacts = Path.join(import.meta.dirname, "..", "fixtures", "artifacts", "foundry")
const load = (contract: `${string}.sol:${string}`) =>
  Effect.promise(() => loadFoundryArtifact({ out: artifacts, contract }))
const salt = keccak256(toHex("devnet/test/counter"))

layer(TestChain.layer, { excludeTestServices: true })((it) => {
  describe("deployArtifact", () => {
    it.effect("deploys with constructor arguments, registers the label and returns a contract instance", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const counter = yield* load("Counter.sol:Counter")
          const deployed = yield* use(client, (c) => deployArtifact(c, { artifact: counter, args: [BigInt(5)] }))
          const count = yield* use(client, () => deployed.contract.read.count())

          assert.strictEqual(count, BigInt(5))
          assert.strictEqual(deployed.receipt?.status, "success")
          assert.strictEqual(getAbiRegistry(client).lookup(deployed.address)?.label, "Counter")
        })
      ))

    it.effect("links a library deployed first", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const mathLib = yield* load("Linked.sol:MathLib")
          const usesLib = yield* load("Linked.sol:UsesLib")
          const library = yield* use(client, (c) => deployArtifact(c, { artifact: mathLib }))
          const deployed = yield* use(
            client,
            (c) => deployArtifact(c, { artifact: usesLib, libraries: { MathLib: library.address } })
          )

          assert.strictEqual(yield* use(client, () => deployed.contract.read.triple([BigInt(4)])), BigInt(12))
        })
      ))

    it.effect("deploys through the deterministic deployer at the predicted address, once", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const counter = yield* load("Counter.sol:Counter")
          const predicted = predictAddress({ artifact: counter, args: [BigInt(1)], salt })
          const first = yield* use(
            client,
            (c) => deterministicDeploy(c, { artifact: counter, args: [BigInt(1)], salt })
          )
          const again = yield* use(client, (c) => deployArtifact(c, { artifact: counter, args: [BigInt(1)], salt }))

          assert.strictEqual(first.address, predicted)
          assert.isTrue(first.deployed)
          assert.strictEqual(again.address, predicted)
          assert.isUndefined(again.hash)
          assert.strictEqual(yield* use(client, () => again.contract.read.count()), BigInt(1))
        })
      ))

    it.effect("rejects a reverting constructor with the revert", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          // Init code that reverts at once: PUSH1 0 PUSH1 0 REVERT.
          const reverting = parseArtifact({ abi: [], bytecode: { object: "0x60006000fd" } })
          const error = yield* Effect.flip(
            use(client, (c) => deployArtifact(c, { artifact: reverting, gas: BigInt(100_000) }))
          )

          assert.instanceOf(error.cause, TransactionRevertedError)
        })
      ))
  })

  describe("etchArtifact", () => {
    it.effect("writes runtime code without running the constructor", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const counter = yield* load("Counter.sol:Counter")
          const address = "0x00000000000000000000000000000000000c0de1"
          yield* use(client, (c) => etchArtifact(c, { address, artifact: counter, label: "Etched" }))
          const count = yield* use(client, (c) => c.readContract({ address, abi: counterAbi, functionName: "count" }))

          assert.strictEqual(count, BigInt(0))
          assert.strictEqual(getAbiRegistry(client).lookup(address)?.label, "Etched")
        })
      ))

    it.effect("refuses immutables unless they may stay zero", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const immutable = yield* load("Immutable.sol:Immutable")
          const address = "0x00000000000000000000000000000000000c0de2"
          const refused = yield* Effect.flip(use(client, (c) => etchArtifact(c, { address, artifact: immutable })))
          yield* use(client, (c) => etchArtifact(c, { address, artifact: immutable, immutables: "zero" }))

          assert.instanceOf(refused.cause, DeployError)
          assert.strictEqual((refused.cause as DeployError).kind, "Immutables")
          assert.strictEqual(
            yield* use(client, (c) => c.readContract({ address, abi: immutable.abi, functionName: "seed" })),
            BigInt(0)
          )
        })
      ))
  })

  describe("label and the chain verb", () => {
    it.effect("names an address, and chain.deploy deploys through the chain's client", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          label(client, { address: other, label: "Bob" })
          const deployed = yield* Verbs.deploy(client, {
            artifact: { abi: counterAbi, bytecode: counterBytecode },
            args: [BigInt(9)],
            label: "MyCounter"
          })

          assert.strictEqual(getAbiRegistry(client).lookup(other)?.label, "Bob")
          assert.strictEqual(getAbiRegistry(client).lookup(deployed.address)?.label, "MyCounter")
          assert.strictEqual(yield* use(client, () => deployed.contract.read.count()), BigInt(9))
        })
      ))
  })
})

describe("deterministicDeploy without the deployer", () => {
  it.live("fails with DeployError naming the missing deployer", () =>
    Effect.scoped(Effect.gen(function*() {
      const anvil = yield* startAnvil({ options: { evm: { disableCreate2Deployer: true } } })
      const client = createDevnetClient({
        chain: localChain(foundry, { id: anvil.chainId, rpcUrl: anvil.rpcUrl }),
        transport: devnetTransport(makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "l1", chainId: anvil.chainId })),
        family: "ethereum",
        account: privateKeyToAccount(Redacted.value(anvil.accounts[0]!.privateKey))
      })
      const counter = yield* load("Counter.sol:Counter")
      const error = yield* Effect.flip(
        use(client, (c) => deterministicDeploy(c, { artifact: counter, args: [BigInt(1)], salt }))
      )

      assert.strictEqual((error.cause as DeployError).kind, "DeployerMissing")
    })).pipe(Effect.provide(anvilServices)))
})
