import { opStack } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"

export const record = defineDevnet({
  chains: {
    // devnet-expect: which is not declared
    op: opStack({ chainId: 10, parent: "l1" })
  }
})
