import { Chain, Devnet } from "devnet/effect"

export default class Fixture extends Devnet.make("vitest-fixture").add({ l1: Chain.ethereum() }) {}
