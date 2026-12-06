import { opStack } from "devnet/effect/internal/chainConfig"
import { make } from "devnet/effect/internal/declaration"

export const builder = make("x").add({
  // devnet-expect: which is not declared
  op: opStack({ chainId: 10, parent: "l1" })
})
