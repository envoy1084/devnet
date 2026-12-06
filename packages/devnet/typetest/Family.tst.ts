import type { Family, Hardfork } from "devnet/effect"
import { Family as Families } from "devnet/effect"
import { describe, expect, it } from "tstyche"
import { zksync } from "viem/chains"

describe("Family", () => {
  it("carries its hardfork names and capabilities", () => {
    expect<Family.Family.HardforkOf<typeof Families.base>>().type.toBe<Hardfork.Base>()
    expect<Family.Family.AliasOf<typeof Families.ethereum>>().type.toBe<Hardfork.EthereumAlias>()
    expect<Family.Family.CapabilitiesOf<typeof Families.tempo>>().type.toBe<"tempoTransactions" | "eip7702">()
    expect<"aa">().type.not.toBeAssignableTo<Family.Family.CapabilitiesOf<typeof Families.tempo>>()
  })

  it("custom inherits its base family's names", () => {
    const zk = Families.custom({ chain: zksync, base: Families.opStack })

    expect<Family.Family.HardforkOf<typeof zk>>().type.toBe<Hardfork.OpStack>()
    expect<Family.Family.HardforkInput<typeof zk>>().type.toBe<Hardfork.OpStack | "mainnet">()
  })

  it("presets pin a hardfork of their family", () => {
    expect(Families.presets.unichain.hardfork).type.toBe<Hardfork.OpStack>()
    expect(Families.presets.linea.hardfork).type.toBe<Hardfork.Ethereum>()
  })
})
