import { devnetTest } from "devnet/vitest"
import { inject } from "vitest"

import Fixture from "../../devnet.ts"
import { write } from "../../write.ts"

const test = devnetTest(Fixture).isolated()

test("gets a devnet of its own", async ({ devnet, l1 }) => {
  await devnet.clock.advance("30 days")
  write({
    test: "private",
    rpcUrl: l1.rpcUrl,
    slotUrl: inject("devnet:descriptor").slots[0]!.manifest.chains.l1!.rpcUrl
  })
})
