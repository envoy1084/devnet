import { base, ethereum, tempo } from "devnet/effect/internal/chainConfig"
import { make } from "devnet/effect/internal/declaration"

import { tokens } from "../../../typetest/fixtures/standIns.ts"

const chains = { l1: ethereum(), app: base({ chainId: 8453 }), t: tempo() }
const usd = tokens({ chains: ["app"], tokens: { USDC: { decimals: 6 } } })

export const builder = make("x").add(chains).enable(usd).enable(
  // devnet-expect: is used twice; rename the second with .as("<name>")
  usd.on("l1")
)
