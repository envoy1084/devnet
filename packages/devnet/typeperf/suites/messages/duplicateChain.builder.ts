import { ethereum } from "devnet/effect/internal/chainConfig"
import { make } from "devnet/effect/internal/declaration"

export const builder = make("x").add({ l1: ethereum() }).add({
  // devnet-expect: is already declared
  l1: ethereum()
})
