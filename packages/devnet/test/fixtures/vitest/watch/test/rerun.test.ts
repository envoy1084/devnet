import { devnetTest } from "devnet/vitest"

import { holder, write } from "../../write.ts"

// A fresh copy on every run: the test rewrites the declaration between runs of one Vitest instance.
const { default: Fixture } = await import(`${process.env.DEVNET_FIXTURE_DECLARATION!}?run=${Date.now()}`)

// No isolation: what the test writes stays until a rerun reverts the slot to its baseline.
const test = devnetTest(Fixture as never, { isolation: "none" })

test("writes without isolation", async ({ devnet }) => {
  const l1 = (devnet as never as {
    l1: {
      client: { getBalance: (a: unknown) => Promise<bigint>; getChainId: () => Promise<number> }
      rpcUrl: string
      setBalance: (a: unknown) => Promise<void>
    }
  }).l1
  write({
    before: await l1.client.getBalance({ address: holder }),
    chainId: await l1.client.getChainId(),
    rpcUrl: l1.rpcUrl
  })
  await l1.setBalance({ address: holder, value: 5n })
})
