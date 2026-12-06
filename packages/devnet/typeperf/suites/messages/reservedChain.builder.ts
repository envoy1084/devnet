import { ethereum } from "devnet/effect/internal/chainConfig"
import { make } from "devnet/effect/internal/declaration"

export const builder = make("x").add({
  // devnet-expect: is reserved by the devnet handle
  snapshot: ethereum()
})
