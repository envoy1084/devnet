import { base, ethereum, tempo } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"

import { app } from "../../../typetest/fixtures/realistic.ts"
import { tokens } from "../../../typetest/fixtures/standIns.ts"

const chains = { l1: ethereum(), app: base({ chainId: 8453 }), t: tempo() }

export const record = defineDevnet({
  chains,
  modules: [
    tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } }),
    // devnet-expect: which is not enabled on chain
    app
  ]
})
