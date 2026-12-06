import { opStack, tempo } from "devnet/effect/internal/chainConfig"
import { make } from "devnet/effect/internal/declaration"

export const builder = make("x").add({ t: tempo() }).add({
  // devnet-expect: needs an ethereum-family parent
  op: opStack({ chainId: 10, parent: "t" })
})
