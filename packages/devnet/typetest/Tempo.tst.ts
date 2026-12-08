import type * as DevnetError from "devnet/effect/DevnetError"
import type { DevnetHandle, EffectChain } from "devnet/effect/internal/surface"
import * as Tempo from "devnet/effect/Tempo"
import type * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import { describe, expect, it } from "tstyche"
import type { Address, LocalAccount } from "viem"

import type { config } from "./fixtures/realistic.ts"

type Config = typeof config
declare const pay: EffectChain<Config, "t">
declare const l1: EffectChain<Config, "l1">
declare const handle: DevnetHandle<Config>
declare const sponsor: LocalAccount
declare const holder: Address

describe("Tempo", () => {
  it("takes a Tempo chain, data-first and data-last", () => {
    type Funded = Effect.Effect<{ readonly token: Address; readonly balance: bigint }, DevnetError.DevnetError>

    expect(Tempo.fundFeeToken(pay, { to: holder, amount: BigInt(1) })).type.toBe<Funded>()
    expect(Tempo.fundFeeToken({ to: holder, amount: BigInt(1) })(pay)).type.toBe<Funded>()
    expect(Tempo.getFinalization(pay)).type.toBe<Effect.Effect<Tempo.CertifiedBlock, DevnetError.DevnetError>>()
    expect(Tempo.getFinalization({ height: BigInt(1) })(pay)).type.toBe<
      Effect.Effect<Tempo.CertifiedBlock, DevnetError.DevnetError>
    >()
    expect(Tempo.classifyTransaction(pay, { serializedTransaction: "0x" })).type.toBe<
      Effect.Effect<Tempo.TransactionClassification, DevnetError.DevnetError>
    >()
    expect(Tempo.withFeePayer(pay, sponsor)).type.toBe<
      Effect.Effect<Tempo.SponsorChange, DevnetError.DevnetError, Scope.Scope>
    >()
  })

  it("refuses a chain of another family", () => {
    expect(Tempo.consensusIdentity).type.not.toBeCallableWith(l1)
    expect(Tempo.withFeePayer).type.not.toBeCallableWith(l1, sponsor)
    expect(Tempo.setFeeAmmLiquidity).type.not.toBeCallableWith(l1, {
      userToken: holder,
      validatorToken: holder,
      amount: BigInt(1)
    })
  })

  it("puts tempo verbs on Tempo chains only", () => {
    expect(pay.tempo).type.toBe<Tempo.Verbs>()
    expect(l1).type.not.toHaveProperty("tempo")
    expect(handle.t.tempo.withFeePayer(sponsor)).type.toBe<Promise<Tempo.SponsorChange & AsyncDisposable>>()
    expect(handle.t.tempo.getFinalization()).type.toBe<Promise<Tempo.CertifiedBlock>>()
    expect(handle.l1).type.not.toHaveProperty("tempo")
  })
})
