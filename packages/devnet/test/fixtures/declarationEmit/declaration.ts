// A package that publishes devnet declarations and modules. `pnpm check:dist` emits its declarations against the
// built devnet and fails when they name a path devnet's exports close.
import { defineDevnet, defineModule, ethereum, module } from "devnet"
import { Chain, Devnet, Module, SetupModule } from "devnet/effect"
import { canonical } from "devnet/modules/canonical"
import { feeds } from "devnet/modules/feeds"
import { safe } from "devnet/modules/safe"
import { tokens } from "devnet/modules/tokens"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import { counterAbi, counterBytecode } from "./abi.ts"

export const counter = SetupModule.define()({
  name: "counter",
  identifier: "fixture/counter",
  version: "1",
  options: Schema.Struct({ start: Schema.BigInt }),
  setup: (ctx, options) =>
    Effect.map(
      ctx.deploy({ label: "Counter", abi: counterAbi, bytecode: counterBytecode, args: [options.start] }),
      (contract) => ({ counter: contract })
    ),
  expose: (_ctx, data) => ({ count: () => data.counter.read.count() })
})

export const counterRef = counter.ref

export const promiseCounter = defineModule({
  name: "promiseCounter",
  identifier: "fixture/promise-counter",
  version: "1",
  setup: async (ctx) => ({
    counter: await ctx.deploy({ label: "PromiseCounter", abi: counterAbi, bytecode: counterBytecode, args: [0n] })
  })
})

export const reader = SetupModule.make({
  name: "reader",
  chains: ["l1"],
  dependsOn: [SetupModule.optional(counter.ref)],
  setup: (ctx) => Effect.succeed({ found: ctx.modules.counter !== undefined })
})

export const promiseReader = module({
  name: "promiseReader",
  chains: ["l1"],
  setup: async () => ({ ready: true })
})

export const relay = Module.define()({ name: "relay", identifier: "fixture/relay" })

export class Local extends Devnet.make("local")
  .add({ l1: Chain.ethereum(), l2: Chain.opStack({ parent: "l1" }) })
  .enable(
    tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } }),
    canonical({ chains: ["l1"], include: ["multicall3"] }),
    feeds({ chains: ["l1"], feeds: { "ETH/USD": { decimals: 8, answer: 3000_00000000n } } }),
    safe({ chains: ["l1"], versions: ["1.4.1"] }),
    counter({ chains: ["l1", "l2"], start: 1n }),
    reader,
    relay({ chains: ["l2"] })
  )
{}

export const Builder = Devnet.make("builder")
  .add({ l1: Chain.ethereum() })
  .enable(counter({ chains: ["l1"], start: 0n }), promiseCounter({ chains: ["l1"] }))

export const RecordForm = defineDevnet({
  id: "record",
  chains: { l1: ethereum() },
  modules: [counter({ chains: ["l1"], start: 2n }), promiseReader]
})
