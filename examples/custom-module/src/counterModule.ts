// src/counterModule.ts
import { module } from "devnet"

import { Counter } from "./counter.ts"

// #region module
// Runs once per chain, then comes from `.devnet/cache`: the second start runs no setup.
export const counterModule = module({
  name: "counter",
  chains: ["l1"],
  // Part of the cache key: bump it when `setup` or a function it calls changes.
  version: "1",
  setup: async (ctx) => ({
    // CREATE2 with a salt from the module and the label, so the address never moves.
    counter: await ctx.deploy({ label: "Counter", artifact: Counter, args: [41n] })
  }),
  // Runs in every process that uses the devnet: it reads and never writes.
  expose: (_ctx, data) => ({ count: () => data.counter.read.count() })
})
// #endregion
