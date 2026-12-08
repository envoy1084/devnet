import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { DevnetAssertionError, userOpCompliant } from "devnet/assert"
import { createDevBundler } from "devnet/bundler"
import { aa } from "devnet/modules/aa"
import { entryPoint07Address, type UserOperation } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import { aaContracts } from "../effect/bundler/bundler.test-utils.ts"
import { deployProbesWith, operationWith } from "../effect/bundler/erc7562/probes.ts"

const entryPoint = { entryPoint: entryPoint07Address }

describe("ERC-7562 validation (Promise)", () => {
  it("createDevBundler's validate reports violations, and userOpCompliant lists them", async () => {
    await using devnet = await createDevnet(
      defineDevnet({ id: "promise-compliance", chains: { l1: ethereum() }, modules: [aaContracts(["l1"])] }),
      { handleSignals: false }
    )
    await using bundler = await createDevBundler({ rpc: devnet.l1, http: false })
    const probes = await deployProbesWith(devnet.l1.client)
    const banned = await operationWith(devnet.l1.client, probes, {
      action: "NUMBER",
      entity: "factory",
      staked: false,
      expect: "OP-011"
    }, BigInt(1))
    const clean = await operationWith(devnet.l1.client, probes, {
      action: "",
      entity: "paymaster",
      staked: false,
      expect: "ok"
    }, BigInt(2))

    const report = await bundler.validate(banned, entryPoint)
    const failure = await userOpCompliant(bundler, banned, entryPoint).then(() => undefined, (error: unknown) => error)
    const passed = await userOpCompliant(bundler, clean, entryPoint)

    assert.isFalse(report.ok)
    assert.deepStrictEqual(report.violations.map((violation) => violation.rule), ["OP-011"])
    assert.deepStrictEqual(report.entities.map((entity) => [entity.role, entity.staked]), [
      ["account", false],
      ["factory", false]
    ])
    assert.instanceOf(failure, DevnetAssertionError)
    assert.include((failure as Error).message, "factory uses banned opcode: NUMBER (OP-011)")
    assert.isTrue(passed.ok)
    // Validation alone admits nothing, so nothing is seen.
    assert.deepStrictEqual(await bundler.reputation.dump(entryPoint07Address), [])
    assert.strictEqual(passed.trace.collector, "js")
    assert.isAbove(passed.trace.steps, 0)
  })

  it("the aa module's dev bundler validates a sponsored SimpleAccount operation", async () => {
    await using devnet = await createDevnet(
      defineDevnet({ id: "promise-compliance-aa", chains: { l1: ethereum() }, modules: [aa({ chains: ["l1"] })] }),
      { handleSignals: false }
    )
    const owner = privateKeyToAccount(`0x${"c7".padStart(64, "0")}`)
    const account = await devnet.l1.aa.accounts.simple({ owner })
    const client = devnet.l1.aa.bundler!.client({ account, sponsor: true })
    // viem's prepared operation keeps every field optional in its type; at run time it is complete.
    const prepared = await client.prepareUserOperation({
      calls: [{ to: owner.address, value: BigInt(0) }]
    }) as UserOperation
    const operation = { ...prepared, signature: await account.signUserOperation(prepared as never) }

    const report = await devnet.l1.aa.bundler!.validate(operation, { entryPoint: account.entryPoint.address })

    assert.deepStrictEqual(report.violations, [])
    assert.deepStrictEqual(report.entities.map((entity) => [entity.role, entity.staked]), [
      ["account", false],
      ["factory", false],
      ["paymaster", true]
    ])
    assert.strictEqual(report.entities[2]?.stake, BigInt(10) ** BigInt(18))
  })
})
