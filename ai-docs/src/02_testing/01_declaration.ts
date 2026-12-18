/**
 * @title Sharing a deployment between tests
 *
 * The Vitest plugin starts a devnet for each worker. Pass the declaration to
 * `devnetTest` to get a fixture for each chain. Put shared contracts in the
 * declaration and arrange the state needed by a particular test inside the test.
 */
// 01_declaration.ts
import { defineDevnet, ethereum } from "devnet"
import { tokens } from "devnet/modules/tokens"

export default defineDevnet({
  chains: { l1: ethereum() },
  modules: [tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })]
})
