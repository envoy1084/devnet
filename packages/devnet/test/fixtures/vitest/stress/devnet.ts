import { Chain, Devnet } from "devnet/effect"
import { aa } from "devnet/modules/aa"

export default class Stress extends Devnet.make("stress").add({
  l1: Chain.ethereum(),
  op: Chain.opStack({ parent: "l1" })
}).enable(aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"] })) {}
