import { base, ethereum, tempo } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"
import { module } from "devnet/effect/internal/setupModule"

const chains = { l1: ethereum(), app: base({ chainId: 8453 }), t: tempo() }

const contracts = module({ name: "contracts", chains: ["l1"], setup: async () => ({}) })

export const record = defineDevnet({
  chains,
  modules: [
    // devnet-expect: collides with a chain handle member
    contracts
  ]
})
