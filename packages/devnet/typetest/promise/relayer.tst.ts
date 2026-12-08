import type { Relayer } from "devnet/effect"
import type { RelayerHandle } from "devnet/modules/relayer"
import { describe, expect, it } from "tstyche"

describe("relayer parity", () => {
  it("has the same members on the Promise and Effect relayers", () => {
    expect<keyof RelayerHandle<"a">>().type.toBe<keyof Relayer.Service<"a">>()
  })

  it("resolves to what the Effect relayer succeeds with", () => {
    type Flushed<S> = S extends { readonly flush: (...args: any) => infer R } ? R : never
    expect<Awaited<Flushed<RelayerHandle<"a">>>>().type.toBe<ReadonlyArray<Relayer.Delivery<"a">>>()
  })
})
