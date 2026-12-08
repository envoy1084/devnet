import { devnetTest } from "devnet/vitest"
import { privateKeyToAccount } from "viem/accounts"

import { write } from "../../write.ts"
import WithAa from "../devnet.ts"

const test = devnetTest(WithAa)
const recipient = "0x00000000000000000000000000000000000000ab"

test("refuses sponsorship after a policy change", async ({ l1 }) => {
  await l1.aa.paymaster!.setPolicy({ id: "devnet", sponsor: "never" })
  const account = await l1.aa.accounts.simple({ owner: privateKeyToAccount(`0x${"b1".padStart(64, "0")}`) })
  const refused = await l1.aa
    .sendUserOperation({ account, calls: [{ to: recipient, value: 0n }], sponsor: true })
    .then(() => undefined, (error: Error) => error.message)
  write({ test: "refused", refused: refused ?? null, url: l1.aa.bundler!.url })
})

test("sponsors again in the next test", async ({ l1 }) => {
  const account = await l1.aa.accounts.simple({ owner: privateKeyToAccount(`0x${"b2".padStart(64, "0")}`) })
  const { receipt } = await l1.aa.sendUserOperation({ account, calls: [{ to: recipient, value: 0n }], sponsor: true })
  write({ test: "sponsored", success: receipt.success })
})
