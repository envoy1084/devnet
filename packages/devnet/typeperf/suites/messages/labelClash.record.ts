import { base, ethereum, tempo } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"

import { canonical } from "../../../typetest/fixtures/standIns.ts"

const chains = { l1: ethereum(), app: base({ chainId: 8453 }), t: tempo() }

export const record = defineDevnet({
  chains,
  modules: [
    canonical({ chains: ["l1"] }),
    // devnet-expect: is exported by
    canonical({ chains: ["l1"] }).as("canonical2")
  ]
})
