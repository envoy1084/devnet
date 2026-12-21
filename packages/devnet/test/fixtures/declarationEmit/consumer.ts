// A project that uses the declarations `declaration.ts` publishes, type-checked against their emitted `.d.ts`.
import type { DevnetHandle } from "devnet"
import { Chain, Devnet } from "devnet/effect"

import { Builder, counter, Local, type RecordForm, relay } from "./declaration.ts"

export const layer = Devnet.layer(Local)

export const l1 = Devnet.chain(Builder, "l1")

export const count = (devnet: Devnet.Handle<typeof Local>) => devnet.l1.counter.count()

export const address = (devnet: DevnetHandle<typeof RecordForm>) => devnet.l1.contracts.Counter.address

export const Again = Devnet.make("again")
  .add({ l1: Chain.ethereum() })
  .enable(counter({ chains: ["l1"], start: 3n }), relay({ chains: ["l1"] }))
