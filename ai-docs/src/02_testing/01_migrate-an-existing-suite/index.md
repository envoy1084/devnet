# Migrating an existing test suite

Keep the test that exercises your application. Change how it gets a chain and a signer first. This lets you
compare the same assertion before and after the migration.

For example, if your SDK submits an order, keep calling the SDK. Sending a transaction directly from the test
would skip the signing and encoding code you want to exercise.

## Finding the test environment

Run the failing test alone and with the files that ran alongside it in CI. Save the first failure, the number of
workers and the shuffle seed. Check where the test gets its RPC URL. Follow it into the application as well as
the test.

| Existing setup                                                | Where it belongs                                                                                                                                                           |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A shell script starts Anvil and waits for a port              | [Vitest plugin](../02_test-with-vitest/index.md#add-the-plugin) or [Playwright global setup](../04_test-a-dapp-with-playwright/index.md#start-the-devnets-in-global-setup) |
| A fixture deploys contracts once and saves a snapshot         | A [setup module](../../08_modules/02_write-a-setup-module/index.md) prepares the deployment before the first test                                                          |
| A helper signs every user's transactions with one private key | The test's `account` fixture, unless the address is part of the contract's configuration                                                                                   |
| An SDK uses a URL captured when the module loads              | Construct the SDK in the fixture using the worker's chain handle                                                                                                           |
| A browser uses an RPC URL injected by Vite                    | [Pass the browser URLs to the dev server](../04_test-a-dapp-with-playwright/index.md#give-the-dev-server-the-devnets-urls)                                                 |
| An indexer persists its last processed block                  | Reset its storage explicitly or [register it for isolation](../../08_modules/03_write-a-process-module/index.md#revert-the-modules-state-with-the-devnet)                  |

Keep the existing contract build and any Forge tests. You can [load the artifacts](../../05_contracts/01_deploy-contracts-from-artifacts/index.md) from that build in the integration suite.

## Moving the client into the fixture

A helper that creates a client at module scope can keep using the first worker's URL. Pass in the transport when
constructing the client. If the application accepts a viem client directly, pass `l1.client`.

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ chains: { l1: ethereum() } })
```

Point the [Vitest plugin](../02_test-with-vitest/index.md#add-the-plugin) at `./test/devnet.ts`. The following test is a
diagnostic you can use during the migration. Writing through the fixture and reading through the application
client checks more than comparing chain IDs. Two workers can have the same chain ID.

```ts
// test/routing.test.ts
import { devnetTest } from "devnet/vitest"
import { createPublicClient, http, parseEther } from "viem"
import { expect } from "vitest"
import Local from "./devnet.ts"

const test = devnetTest(Local)

test("the public client reads from the worker's chain", async ({ account, l1 }) => {
  const client = createPublicClient({ transport: http(l1.rpcUrl) })

  // Use a value different from the fixture's initial balance.
  const balance = parseEther("3.25")
  await l1.setBalance({ address: account.address, value: balance })
  expect(await client.getBalance({ address: account.address })).toBe(balance)
})
```

Once the original test uses the worker's client, remove the temporary diagnostic. Keep the assertion on the
application's behavior.

## Waiting for the result the user observes

A fixed delay after submitting an order can hide several different races. Wait at the boundary you are testing.

- If an SDK returns a transaction hash, call `waitForTransactionReceipt` and check the receipt status.
  A chain handle's `send` already waits for mining.
- For a [user operation](../../06_account-abstraction/01_send-user-operations/index.md), check the operation receipt's
  `success` field. The bundle can be mined even if a call reverted.
- For a [relayed message](../../07_cross-chain/01_relay-op-stack-deposits-and-withdrawals/index.md), check the state on the
  destination chain. A source receipt only confirms submission.
- For a browser test, keep the Playwright assertion on the rendered result. A mined block cannot tell you
  when the application has refreshed its query.

## Checking isolation

Run the same files with the original worker count. For Vitest, include more than one file to exercise multiple
workers. For Playwright, use the original browser project.

```sh
pnpm exec vitest run --sequence.shuffle --repeats 2
pnpm exec playwright test --workers=2 --repeat-each=2
```

If the failure persists, compare the [RPC report](../02_test-with-vitest/index.md#read-the-failure-report) with the failing
run. Check writes that outlive the test and state outside the chain before adding retries.

Remove the old startup script only after checking its other callers. A developer running the app locally may
still need it. For that case, see [running a devnet alongside your app](../../09_running/01_run-a-devnet-for-your-app/index.md).
