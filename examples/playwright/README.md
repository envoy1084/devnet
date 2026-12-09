# Playwright

A Vite dApp tested with Playwright: devnet injects a test wallet that wagmi discovers through EIP-6963, and each test
runs on a devnet of its worker.

## Run it

You need Node 22.19 or later, anvil 1.10.1 (`foundryup --install v1.10.1`) and Playwright's Chromium.

```sh
pnpm install
pnpm --filter @devnet-examples/playwright exec playwright install chromium
pnpm --filter @devnet-examples/playwright test
```

The first run is slower: Vite prepares the app's dependencies once.

## Files

- [`playwright.config.ts`](playwright.config.ts): the global setup, and a Vite dev server started with
  `devnetAppEnv`, which gives the app the chain's RPC URL and chain id.
- [`e2e/devnet.setup.ts`](e2e/devnet.setup.ts): `devnetGlobalSetup`, one devnet per Playwright worker.
- [`e2e/send.spec.ts`](e2e/send.spec.ts): `devnetTest` fixtures. A test clicks Connect and Send in the page, then
  checks the balance with `devnet.l1.client`. The next test starts from the baseline.
- [`src/main.ts`](src/main.ts): the dApp. `createConfig` from `@wagmi/core` lists no connectors, so wagmi discovers
  the "Devnet" wallet through EIP-6963 and connects with an injected connector.
- [`devnet.config.ts`](devnet.config.ts): the declaration, one chain.
