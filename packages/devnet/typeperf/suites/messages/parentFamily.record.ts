import { opStack, tempo } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"

export const record = defineDevnet({
  chains: {
    t: tempo(),
    // devnet-expect: needs an ethereum-family parent
    op: opStack({ chainId: 10, parent: "t" })
  }
})
