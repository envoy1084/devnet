import type { AnvilOptions } from "devnet/effect"
import type { Millis, Seconds } from "devnet/effect/Units"
import { describe, expect, it } from "tstyche"

type Options = AnvilOptions.AnvilOptions
declare const seconds: Seconds
declare const millis: Millis

describe("AnvilOptions", () => {
  it("mutually exclusive flags are unions", () => {
    expect<{ readonly server: { readonly cors: "disabled" } }>().type.toBeAssignableTo<Options>()
    expect<{ readonly server: { readonly cors: { readonly allowOrigin: "*" } } }>().type.toBeAssignableTo<Options>()
    expect<{ readonly evm: { readonly gasLimit: "disabled"; readonly codeSizeLimit: "disabled" } }>().type
      .toBeAssignableTo<Options>()
    expect<{ readonly accounts: { readonly mnemonic: { readonly random: 24 } } }>().type.toBeAssignableTo<Options>()
    expect<{ readonly accounts: { readonly mnemonic: { readonly random: 13 } } }>().type.not.toBeAssignableTo<
      Options
    >()
  })

  it("a fork names either a block or a transaction, and a chain id only with a block", () => {
    expect<{ readonly fork: { readonly url: "http://x"; readonly blockNumber: bigint } }>().type.toBeAssignableTo<
      Options
    >()
    expect<{ readonly fork: { readonly url: "http://x"; readonly transactionHash: `0x${string}` } }>().type
      .toBeAssignableTo<Options>()
    expect<{
      readonly fork: { readonly url: "http://x"; readonly blockNumber: bigint; readonly transactionHash: `0x${string}` }
    }>().type.not.toBeAssignableTo<Options>()
    expect<{ readonly fork: { readonly url: "http://x"; readonly chainId: 1 } }>().type.not.toBeAssignableTo<Options>()
    expect<{ readonly fork: { readonly blockNumber: bigint } }>().type.not.toBeAssignableTo<Options>()
  })

  it("state files and history settings exclude each other", () => {
    expect<{ readonly state: { readonly path: "s.json" } }>().type.toBeAssignableTo<Options>()
    expect<{ readonly state: { readonly load: "a.json"; readonly dump: "b.json" } }>().type.toBeAssignableTo<Options>()
    expect<{ readonly state: { readonly path: "s.json"; readonly load: "a.json" } }>().type.not.toBeAssignableTo<
      Options
    >()
    expect<{ readonly state: { readonly pruneHistory: true; readonly maxPersistedStates: 4 } }>().type.not
      .toBeAssignableTo<Options>()
  })

  it("mixed mining only exists with interval mining", () => {
    expect<{ readonly mining: { readonly mode: "interval"; readonly blockTime: Seconds; readonly mixed: true } }>()
      .type.toBeAssignableTo<Options>()
    expect<{ readonly mining: { readonly mode: "auto"; readonly mixed: true } }>().type.not.toBeAssignableTo<Options>()
    expect<{ readonly mining: { readonly mode: "interval" } }>().type.not.toBeAssignableTo<Options>()
  })

  it("units are not interchangeable", () => {
    expect({ mining: { mode: "interval", blockTime: seconds } } as const).type.toBeAssignableTo<Options>()
    expect({ mining: { mode: "interval", blockTime: millis } } as const).type.not.toBeAssignableTo<Options>()
    expect({ mining: { mode: "interval", blockTime: 2 } } as const).type.not.toBeAssignableTo<Options>()
    expect({ fork: { url: "http://x", timeout: seconds } } as const).type.not.toBeAssignableTo<Options>()
    expect({ accounts: { balance: BigInt(1) } }).type.not.toBeAssignableTo<Options>()
  })
})
