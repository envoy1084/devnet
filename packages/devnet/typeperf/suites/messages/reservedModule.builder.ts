import { base, ethereum, tempo } from "devnet/effect/internal/chainConfig"
import { make } from "devnet/effect/internal/declaration"
import { module } from "devnet/effect/internal/setupModule"

const chains = { l1: ethereum(), app: base({ chainId: 8453 }), t: tempo() }

const mine = module({ name: "mine", chains: ["l1"], setup: async () => ({}) })

export const builder = make("x").add(chains).enable(
  // devnet-expect: collides with a chain handle member
  mine
)
