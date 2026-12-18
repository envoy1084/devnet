# Test a smart account

Identify the wallet implementation, EntryPoint version, bundler, gas payer and chain before changing
the test. Keep the SDK under test. If it constructs its own clients, point them at the slot's
`l1.aa.bundler!.url` and `l1.aa.paymaster!.url` where those services are enabled.

## Prove who paid

The [account guide](https://github.com/envoy1084/devnet/blob/main/docs/guides/account-abstraction/send-user-operations.md) lists supported account and
EntryPoint combinations. Pin the version the app uses. Kernel and Safe need `permissionless`.
For an app using SimpleAccount v0.7, this declaration gives the first operation a gas sponsor.

```ts
// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"

export default defineDevnet({
  chains: { l1: ethereum() },
  modules: [
    aa({
      chains: ["l1"],
      entryPoints: ["0.7"],
      accounts: ["simple"],
      paymaster: {
        policies: [{ id: "trial", sponsor: "always", maxOps: 1 }]
      }
    })
  ]
})
```

With the [Vitest plugin](runners.md), fund the smart account for the value it sends. Sponsorship
covers gas. The owner's balance and the smart account's balance are separate.

```ts
// test/sponsorship.test.ts
import { userOpSponsored } from "devnet/assert"
import { devnetTest } from "devnet/vitest"
import { parseEther } from "viem"
import { expect } from "vitest"
import config from "../devnet.config.ts"

const test = devnetTest(config)

test("sponsors the first payment", async ({ l1, account }) => {
  const sender = await l1.aa.accounts.simple({ owner: account })
  const to = "0x000000000000000000000000000000000000dEaD"
  const value = parseEther("0.1")
  await l1.setBalance({ address: sender.address, value })

  const { hash, receipt } = await l1.aa.sendUserOperation({
    account: sender,
    calls: [{ to, value }],
    sponsor: { policy: "trial" }
  })

  expect(receipt.success).toBe(true)
  await userOpSponsored(l1.client, hash, l1.aa.paymaster!.addresses["0.7"])
  expect(await l1.client.getBalance({ address: to })).toBe(value)
})
```

For a quota test, attempt the second payment **in the same test**. Supply enough value for both
payments so insufficient funds cannot explain the failure. Check the viem error chain for RPC
code `-32000` **and** `data.policy === "trial"`, then verify the recipient balance did not move.
A generic rejection could hide a broken signer. Across workers use serializable policies such as
`"always"` or `"never"` with `senders` or `maxOps`.

See [paymaster policies](https://github.com/envoy1084/devnet/blob/main/docs/guides/account-abstraction/sponsor-gas-with-the-paymaster.md),
[user operation assertions](https://github.com/envoy1084/devnet/blob/main/docs/reference/assert.md) and the [viem bundler client example](https://github.com/envoy1084/devnet/tree/main/examples/account-abstraction).

## Choose a bundler

- Use the in-process dev bundler for the fast path. For validation and reputation rules, follow
  [ERC-7562 validation](https://github.com/envoy1084/devnet/blob/main/docs/guides/account-abstraction/validate-user-operations-with-erc-7562.md).
- To reproduce backend differences, run the same assertions with `bundler: alto()` or
  `bundler: rundler()` from `devnet/modules/aa`. Check [versions, installation and limits](https://github.com/envoy1084/devnet/blob/main/docs/guides/account-abstraction/use-alto-or-rundler.md)
  first. Rundler checks validity windows against wall time. Moving chain time alone cannot advance it.
- For a pending operation use a bundler client in manual mode. Keep its user operation hash, inspect
  pending state, flush the bundler and wait for the user operation receipt. The `aa.sendUserOperation`
  helper already bundles and waits. A [relayer flush](relays.md) advances a different stage.

For a service outside a chain declaration see [standalone bundler](https://github.com/envoy1084/devnet/blob/main/docs/guides/account-abstraction/run-a-standalone-bundler.md).
Check exact options in the [AA reference](https://github.com/envoy1084/devnet/blob/main/docs/reference/modules/aa.md).
