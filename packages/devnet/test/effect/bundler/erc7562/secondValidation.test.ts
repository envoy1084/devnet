import { assert, describe, it, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import { blamed } from "devnet/effect/internal/bundler/erc7562/revalidation"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { type Address, type Hex, parseEther } from "viem"
import { entryPoint07Address, formatUserOperationRequest, type UserOperation } from "viem/account-abstraction"
import { waitForTransactionReceipt, writeContract } from "viem/actions"

import { anvilServices } from "../../../anvil.test-utils.ts"
import { probePaymasterAbi } from "../../../fixtures/contracts/erc7562Probes.ts"
import { aaContracts } from "../bundler.test-utils.ts"
import type { Case } from "./cases.ts"
import { deployProbes, operationFor, type Probes } from "./probes.ts"

class Local extends Devnet.make("erc7562-second").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const withFull = Effect.fnUntraced(function*<A, E, R>(
  body: (bundler: DevBundler.Service, l1: Chain.Handle<"l1", any>, probes: Probes) => Effect.Effect<A, E, R>
) {
  const l1 = yield* Devnet.chain(Local, "l1")
  yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
  const probes = yield* deployProbes(l1)
  const bundler = yield* DevBundler.make({ rpc: l1, validation: "full", bundling: "manual", http: false })
  return yield* body(bundler, l1, probes)
}, Effect.scoped)

const admit = (bundler: DevBundler.Service, op: UserOperation) =>
  bundler.request({ method: "eth_sendUserOperation", params: [formatUserOperationRequest(op), entryPoint07Address] })

const statusOf = (bundler: DevBundler.Service, hash: unknown) =>
  Effect.map(
    bundler.request({ method: "pimlico_getUserOperationStatus", params: [hash] }),
    (status) => status as { readonly status: string }
  )

const reputationOf = (bundler: DevBundler.Service, address: Hex) =>
  Effect.map(
    bundler.reputation.dump(entryPoint07Address),
    (entries) => entries.find((entry) => entry.address.toLowerCase() === address.toLowerCase())
  )

const call = (l1: Chain.Handle<"l1", any>, address: Address, functionName: string, args: ReadonlyArray<unknown>) =>
  l1.use(async (client) => {
    const hash = await writeContract(client as never, {
      address,
      abi: probePaymasterAbi,
      functionName,
      args,
      account: (client as { readonly account?: unknown }).account
    } as never)
    await waitForTransactionReceipt(client as never, { hash })
  })

const paymasterCase = (action: string, staked: boolean): Case => ({ action, entity: "paymaster", staked, expect: "ok" })

describe("ERC-7562 second validation", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("COD-010: changed code drops the op, bans the staked entity that visited it, and others still land", () =>
        withFull((bundler, l1, probes) =>
          Effect.gen(function*() {
            const visiting = yield* admit(
              bundler,
              yield* operationFor(l1, probes, paymasterCase("target_read", true), BigInt(1))
            )
            const bystander = yield* admit(
              bundler,
              yield* operationFor(l1, probes, { action: "", entity: "account", staked: false, expect: "ok" }, BigInt(2))
            )
            yield* l1.use((client) =>
              client.request({ method: "anvil_setCode" as never, params: [probes.target, "0x6001"] as never })
            )
            const bundles = yield* bundler.flush

            assert.lengthOf(bundles, 1)
            assert.strictEqual((yield* statusOf(bundler, visiting)).status, "rejected")
            assert.notStrictEqual((yield* statusOf(bundler, bystander)).status, "rejected")
            assert.deepInclude(yield* reputationOf(bundler, probes.paymasters.staked), { status: "banned" })
          })
        ))

      it.effect("EREP-015: an account's failure takes the paymaster's opsSeen back", () =>
        withFull((bundler, l1, probes) =>
          Effect.gen(function*() {
            const op = yield* operationFor(l1, probes, paymasterCase("", false), BigInt(3))
            yield* admit(bundler, op)
            const before = yield* reputationOf(bundler, probes.paymasters.unstaked)
            yield* l1.use((client) =>
              client.request({ method: "anvil_setCode" as never, params: [op.sender, "0x00"] as never })
            )
            const bundles = yield* bundler.flush

            assert.deepInclude(before, { opsSeen: 1 })
            assert.deepStrictEqual(bundles, [])
            assert.deepInclude(yield* reputationOf(bundler, probes.paymasters.unstaked), { opsSeen: 0, status: "ok" })
            assert.deepInclude(yield* reputationOf(bundler, op.sender), { opsSeen: 1, status: "ok" })
          })
        ))

      it.effect("a paymaster deposit withdrawn after admission drops the op with AA31, without a ban", () =>
        withFull((bundler, l1, probes) =>
          Effect.gen(function*() {
            const hash = yield* admit(bundler, yield* operationFor(l1, probes, paymasterCase("", false), BigInt(4)))
            yield* call(l1, probes.paymasters.unstaked, "withdraw", [probes.target, parseEther("10")])
            const bundles = yield* bundler.flush

            assert.deepStrictEqual(bundles, [])
            assert.strictEqual((yield* statusOf(bundler, hash)).status, "rejected")
            assert.deepInclude(yield* reputationOf(bundler, probes.paymasters.unstaked), { opsSeen: 1, status: "ok" })
          })
        ))

      it.effect("EREP-055: a context that changed size drops the op and bans the paymaster", () =>
        withFull((bundler, l1, probes) =>
          Effect.gen(function*() {
            yield* call(l1, probes.paymasters.staked, "setContextSize", [BigInt(1)])
            const hash = yield* admit(
              bundler,
              yield* operationFor(l1, probes, paymasterCase("context_sized", true), BigInt(5))
            )
            yield* call(l1, probes.paymasters.staked, "setContextSize", [BigInt(3)])
            const bundles = yield* bundler.flush

            assert.deepStrictEqual(bundles, [])
            assert.strictEqual((yield* statusOf(bundler, hash)).status, "rejected")
            assert.deepInclude(yield* reputationOf(bundler, probes.paymasters.staked), { status: "banned" })
          })
        ))
    }
  )

  it("blames AA1x on the factory, AA2x on the account (the staked factory's, EREP-020), AA3x on the paymaster", () => {
    const op = {
      sender: "0x1111111111111111111111111111111111111111",
      factory: "0x2222222222222222222222222222222222222222"
    } as never
    const unstaked = { account: false, factory: false, paymaster: false, aggregator: false }
    const factoryStaked = { ...unstaked, factory: true }

    assert.strictEqual(blamed(op, unstaked, "AA13 initCode failed or OOG"), "factory")
    assert.strictEqual(blamed(op, unstaked, "AA23 reverted"), "account")
    assert.strictEqual(blamed(op, factoryStaked, "AA23 reverted"), "factory")
    assert.strictEqual(blamed(op, factoryStaked, "account"), "factory")
    assert.strictEqual(blamed(op, unstaked, "AA33 reverted"), "paymaster")
    assert.strictEqual(blamed(op, unstaked, "AA95 out of gas"), undefined)
  })
})
