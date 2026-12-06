import { base, ethereum, tempo } from "devnet/effect/internal/chainConfig"
import { make } from "devnet/effect/internal/declaration"

import { app } from "../../../typetest/fixtures/realistic.ts"

const chains = { l1: ethereum(), app: base({ chainId: 8453 }), t: tempo() }

export const builder = make("x").add(chains).enable(
  // devnet-expect: which is not enabled on chain
  app
)
