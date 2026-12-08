import type { createDevnet } from "devnet"
import { Chain, Devnet, type Relayer } from "devnet/effect"
import { opDeposits, relayer, type RelayerHandle, route } from "devnet/modules/relayer"
import { describe, expect, it } from "tstyche"
import { parseAbiItem } from "viem"

const chains = { l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) }
const mail = route({
  id: "mail",
  source: "l1",
  destination: "op",
  watch: { address: "0x0000000000000000000000000000000000000001", event: parseAbiItem("event Ping(uint256 n)") },
  decode: (log) => log.args,
  plan: () => ({ _tag: "Admin", method: "anvil_setBalance", params: [] })
})

class WithRelayer extends Devnet.make("typed").add(chains).enable(
  relayer({ routes: [opDeposits({ from: "l1", to: "op" }), mail] })
) {}
class Without extends Devnet.make("untyped").add(chains) {}

describe("relayer", () => {
  it("types the route ids on devnet.relayer", () => {
    type Handle = Devnet.Handle<typeof WithRelayer>
    expect<Handle["relayer"]>().type.toBe<Relayer.Service<"l1->op" | "mail">>()
    expect<Handle["relayer"]["flush"]>().type.toBeCallableWith({ route: "mail" })
    expect<Handle["relayer"]["flush"]>().type.not.toBeCallableWith({ route: "op->l1" })
  })

  it("types the Promise handle the same way", () => {
    type Handle = Awaited<ReturnType<typeof createDevnet<typeof WithRelayer>>>
    expect<Handle["relayer"]>().type.toBe<RelayerHandle<"l1->op" | "mail">>()
  })

  it("has no relayer without the module", () => {
    expect<Devnet.Handle<typeof Without>>().type.not.toHaveProperty("relayer")
  })
})
