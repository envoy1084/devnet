// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"
import { tokens } from "devnet/modules/tokens"

// #region config
// `devnet up` reads this file: one chain with a mock USDC.
export default defineDevnet({
  chains: { l1: ethereum() },
  modules: [tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })]
})
// #endregion
