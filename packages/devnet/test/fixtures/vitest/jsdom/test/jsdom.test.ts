import { devnetTest } from "devnet/vitest"

import { write } from "../../write.ts"
import Jsdom from "../devnet.ts"

const test = devnetTest(Jsdom)

test("runs in jsdom on the declaration's chain", async ({ l1 }) => {
  write({ test: "jsdom", window: typeof window, chainId: await l1.client.getChainId() })
})
