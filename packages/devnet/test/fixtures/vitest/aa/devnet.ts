import { Chain, Devnet } from "devnet/effect"
import { aa } from "devnet/modules/aa"

export default class WithAa extends Devnet.make("vitest-aa").add({ l1: Chain.ethereum() }).enable(
  aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"] })
) {}
