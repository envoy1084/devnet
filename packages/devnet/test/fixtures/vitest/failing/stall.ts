// A declaration whose module never finishes starting, like a process that never becomes ready. It needs no chain, so
// it begins as soon as the slot does.
import { Chain, Devnet, Module } from "devnet/effect"
import { Effect } from "effect"

const stall = Module.define<Module.Contribution>()({ name: "stall", start: () => Effect.never })

export default class Stall extends Devnet.make("vitest-stall").add({ l1: Chain.ethereum() }).enable(
  stall({ chains: [] })
) {}
