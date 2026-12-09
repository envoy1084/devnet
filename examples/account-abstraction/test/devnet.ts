// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"

// #region declaration
// EntryPoint v0.7, SimpleAccount, the dev bundler and the mock paymaster on one chain.
export default defineDevnet({
  chains: { l1: ethereum() },
  modules: [aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"] })]
})
// #endregion
