import { defineDevnet, ethereum } from "devnet"
import { tokens } from "devnet/modules/tokens"

// A declaration with a setup module, so `state build` has a layer to cache.
export default defineDevnet({
  id: "cli-modules",
  chains: { l1: ethereum() },
  modules: [tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })]
})

// The same declaration with a changed module option: its cached layer is stale.
export const changed = defineDevnet({
  id: "cli-modules",
  chains: { l1: ethereum() },
  modules: [tokens({ chains: ["l1"], tokens: { USDC: { decimals: 18 } } })]
})
