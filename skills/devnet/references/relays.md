# Test cross-chain delivery

Decide whether the app needs two independent chains or a route that moves messages between them.
`parent` describes the relationship. Deposits also need portal contracts on L1, predeploys on L2 and
a relayer. The bundled superchain supplies local chain IDs 900 and 901 here. Point the app at the
declared IDs and addresses instead of production addresses.

## Stop a deposit before delivery

The relayer is experimental. Use manual mode to separate source confirmation from destination
delivery. For a sponsored browser deposit the declaration below enables account abstraction on L1.
Remove the `aa` module and import for a plain EOA deposit. For an L2 smart account, enable `aa`
on the destination too if its contracts are needed.

```ts
// devnet.config.ts
import { defineDevnet, ethereum, opStack } from "devnet"
import { aa } from "devnet/modules/aa"
import { opDeposits, relayer, superchain } from "devnet/modules/relayer"

const l2ChainId = 901
const op = superchain({ l2: [l2ChainId] })

export default defineDevnet({
  chains: {
    l1: ethereum(op.l1),
    l2: opStack({ parent: "l1", ...op.l2[l2ChainId] })
  },
  modules: [
    aa({ chains: ["l1"], accounts: ["simple"], entryPoints: ["0.7"] }),
    relayer({
      mode: "manual",
      routes: [opDeposits({ from: "l1", to: "l2" })]
    })
  ]
})
```

For a chain-only test follow the [runnable deposit example](https://github.com/envoy1084/devnet/tree/main/examples/cross-chain). After the
L1 receipt, derive the expected L2 hash with `getL2TransactionHashes(receipt)` from `viem/op-stack`.
For an [ERC-4337 operation](accounts.md), pass the underlying transaction receipt. The user
operation hash, L1 transaction hash and L2 delivery hash identify different events.

## Reload while pending

Use the [Playwright setup](runners.md) with the declaration above. This example assumes the app
connects the injected account, deposits 0.25 ETH and shows a receipt after L1 confirmation. Adapt
the actions and locators to the existing app. If the project extends `devnetTest` with an app
fixture, import that `test` instead of creating a second one. Keep the real deposit path.
For a sponsored deposit, also [assert who paid](accounts.md) using the user operation hash.

```ts
// e2e/deposit.spec.ts
import { expect } from "@playwright/test"
import { devnetTest } from "devnet/playwright"
import config from "../devnet.config.ts"

const test = devnetTest(config)

test("resumes one pending deposit after reload", async ({ page, devnet }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Get started" }).click()
  await page.getByRole("button", { name: "Deposit" }).click()

  const receipt = page.locator("#receipt")
  await expect(page.locator("#title")).toHaveText("Deposit pending")
  await expect(receipt).not.toBeEmpty()
  const label = await receipt.innerText()

  await devnet.relayer.scan()
  const pending = await devnet.relayer.pending()
  expect(pending).toHaveLength(1)

  await page.reload()
  await expect(receipt).toHaveText(label)
  await expect(page.locator("#total")).toHaveText("0 ETH")

  const deliveries = await devnet.relayer.flush()
  expect(deliveries.map((delivery) => delivery.destinationTransactionHash)).toEqual([pending[0]!.id])
  expect(deliveries[0]?.receipt?.status).toBe("success")
  await expect(page.locator("#total")).toHaveText("0.25 ETH")
  await expect(page.locator("#title")).toHaveText("Deposit complete")
})
```

`pending()` only lists observed messages. Call `scan()` first. For OP deposits the message ID is
the expected destination transaction hash. Checking the entire delivery list catches a second
deposit already mined by the time of the flush. If the app can retry later, also count submission
requests through completion. Use a balance delta if the recipient starts funded.

For withdrawals follow the separate proof and finalization steps in
[OP Stack deposits and withdrawals](https://github.com/envoy1084/devnet/blob/main/docs/guides/cross-chain/relay-op-stack-deposits-and-withdrawals.md).
Choose the matching routes for [Superchain interop](https://github.com/envoy1084/devnet/blob/main/docs/guides/cross-chain/relay-superchain-interop-messages.md)
or [Arbitrum](https://github.com/envoy1084/devnet/blob/main/docs/guides/cross-chain/relay-arbitrum-messages.md). See the [relayer API](https://github.com/envoy1084/devnet/blob/main/docs/reference/modules/relayer.md)
for filtering, delivering one message or dropping it.
