// test/devnet.ts
import { Chain, Devnet } from "devnet/effect"

// The plugin starts this declaration once per worker; `DevnetTest.layer` attaches to it.
export default class Local extends Devnet.make("effect-example").add({ l1: Chain.ethereum() }) {}
