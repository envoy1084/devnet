import { base, ethereum, tempo } from "devnet/effect/internal/chainConfig"
import { make } from "devnet/effect/internal/declaration"

import { aa } from "../../../typetest/fixtures/standIns.ts"

const chains = { l1: ethereum(), app: base({ chainId: 8453 }), t: tempo() }

export const builder = make("x").add(chains).enable(
  // devnet-expect: which chain
  aa({ chains: ["app", "t"], entryPoints: ["0.7"] })
)
