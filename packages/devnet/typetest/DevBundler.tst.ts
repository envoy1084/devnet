import type * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import type * as DevnetError from "devnet/effect/DevnetError"
import type * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import { describe, expect, it } from "tstyche"
import type { UserOperation } from "viem/account-abstraction"

declare const l1: Chain.Handle<"l1", any>
declare const bundler: DevBundler.Service
declare const userOperation: UserOperation
const entryPoint = "0x0000000071727De22E5E9d8BAf0edAc6f37da032"

describe("DevBundler", () => {
  it("make needs only a scope", () => {
    expect(DevBundler.make({ rpc: l1 })).type.toBe<
      Effect.Effect<DevBundler.Service, DevnetError.DevnetError, Scope.Scope>
    >()
    expect(DevBundler.make({ rpc: { url: "http://127.0.0.1:8545" }, http: false })).type.toBe<
      Effect.Effect<DevBundler.Service, DevnetError.DevnetError, Scope.Scope>
    >()
  })

  it("refuses unknown modes and versions", () => {
    expect(DevBundler.make).type.not.toBeCallableWith({ rpc: l1, bundling: "eager" })
    expect(DevBundler.make).type.not.toBeCallableWith({ rpc: l1, entryPoints: ["0.5"] })
    expect(DevBundler.make).type.not.toBeCallableWith({ rpc: l1, http: true })
  })

  it("serves an optional url", () => {
    expect<DevBundler.Service["url"]>().type.toBe<string | undefined>()
  })

  it("validate returns a report, data-first or data-last", () => {
    expect(DevBundler.validate(bundler, userOperation, { entryPoint })).type.toBe<
      Effect.Effect<DevBundler.ValidationReport, DevnetError.DevnetError>
    >()
    expect(DevBundler.validate(userOperation, { entryPoint })(bundler)).type.toBe<
      Effect.Effect<DevBundler.ValidationReport, DevnetError.DevnetError>
    >()
    expect(DevBundler.validate).type.not.toBeCallableWith(bundler, userOperation)
  })

  it("a violation names a known rule and entity", () => {
    expect<"OP-011">().type.toBeAssignableTo<DevBundler.RuleId>()
    expect<"STO-033">().type.toBeAssignableTo<DevBundler.RuleId>()
    expect<"OP-999">().type.not.toBeAssignableTo<DevBundler.RuleId>()
    expect<DevBundler.Violation["entity"]>().type.toBe<"account" | "factory" | "paymaster" | "aggregator">()
    expect<DevBundler.ValidationReport["trace"]["collector"]>().type.toBe<"js" | "struct">()
  })

  it("compliance options are typed", () => {
    expect(DevBundler.make).type.toBeCallableWith({
      rpc: l1,
      validation: "full",
      compliance: { collector: "struct", minStake: BigInt(1), minUnstakeDelay: 2, precompiles: "chain" }
    })
    expect(DevBundler.make).type.not.toBeCallableWith({ rpc: l1, compliance: { collector: "callTracer" } })
  })

  it("reputation entries carry numbers and a status", () => {
    expect(bundler.reputation.dump(entryPoint)).type.toBe<
      Effect.Effect<ReadonlyArray<DevBundler.ReputationEntry>, DevnetError.DevnetError>
    >()
    expect<DevBundler.ReputationEntry["status"]>().type.toBe<"ok" | "throttled" | "banned">()
    expect(bundler.reputation.set).type.not.toBeCallableWith([{ address: entryPoint, opsSeen: BigInt(1) }], entryPoint)
    expect(DevBundler.make).type.toBeCallableWith({
      rpc: l1,
      compliance: { reputation: false, limits: { banSlack: 5 } }
    })
  })
})
