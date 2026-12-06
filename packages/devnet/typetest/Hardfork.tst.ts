import type { Hardfork } from "devnet/effect"
import { describe, expect, it } from "tstyche"

describe("Hardfork", () => {
  it("each family's input accepts its names, aliases and mainnet", () => {
    expect<"prague" | "pectra" | "mainnet">().type.toBeAssignableTo<
      Hardfork.Input<Hardfork.Ethereum, Hardfork.EthereumAlias>
    >()
    expect<"karst">().type.toBeAssignableTo<Hardfork.Input<Hardfork.OpStack>>()
    expect<"T13">().type.toBeAssignableTo<Hardfork.Input<Hardfork.Tempo>>()
  })

  it("rejects names of other families and latest", () => {
    expect<"prague">().type.not.toBeAssignableTo<Hardfork.Input<Hardfork.OpStack>>()
    expect<"karst">().type.not.toBeAssignableTo<Hardfork.Input<Hardfork.Tempo>>()
    expect<"pectra">().type.not.toBeAssignableTo<Hardfork.Input<Hardfork.Base>>()
    expect<"latest">().type.not.toBeAssignableTo<Hardfork.Input<Hardfork.Ethereum, Hardfork.EthereumAlias>>()
    expect<"bogota">().type.not.toBeAssignableTo<Hardfork.Input<Hardfork.Ethereum, Hardfork.EthereumAlias>>()
  })
})
