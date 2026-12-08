import { Chain, Devnet } from "devnet/effect"

export default class Stress extends Devnet.make("stress").add({
  l1: Chain.ethereum(),
  op: Chain.opStack({ parent: "l1" })
}) {}
