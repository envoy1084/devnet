// test/devnet.ts
import { defineDevnet, ethereum, opStack } from "devnet"
import { opDeposits, relayer, superchain } from "devnet/modules/relayer"

// #region declaration
// The bundled OP Stack genesis: an L1 (chain 900) with the OP contracts, and one L2 (chain 901).
const op = superchain({ l2: [901] })

export default defineDevnet({
  chains: { l1: ethereum(op.l1), op: opStack({ parent: "l1", ...op.l2[901] }) },
  modules: [relayer({ routes: [opDeposits({ from: "l1", to: "op" })] })]
})
// #endregion
