import { base, ethereum, tempo } from "devnet/effect/internal/chainConfig"
import { make } from "devnet/effect/internal/declaration"

import { canonical } from "../../../typetest/fixtures/standIns.ts"

const chains = { l1: ethereum(), app: base({ chainId: 8453 }), t: tempo() }

export const builder = make("x").add(chains).enable(
  // devnet-expect: which is not declared in chains
  canonical({ chains: ["l1", "l2"] })
)
