# devnet

## 0.0.2

### Patch Changes

- [#6](https://github.com/envoy1084/devnet/pull/6) [`4531447`](https://github.com/envoy1084/devnet/commit/453144776085fe89d2398a802112f7ca769b226b) Thanks [@envoy1084](https://github.com/envoy1084)! - `alto()` now fails at start with `VersionUnsupported` when your project overrides Alto's `fastify`, `@fastify/cors` or `@fastify/websocket` to another major, instead of starting an Alto that crashes. The error names the override to remove, such as `"@pimlico/alto>fastify"`.

- [#6](https://github.com/envoy1084/devnet/pull/6) [`6f57976`](https://github.com/envoy1084/devnet/commit/6f5797615620997c23e8875edfcc5bca5ef4c1bf) Thanks [@envoy1084](https://github.com/envoy1084)! - The dev bundler and the `aa` paymaster read an EIP-7702 operation's `eip7702Auth` with any supported viem. With viem older than 2.58.10 they dropped it, so the first operation of a delegated EOA failed with `AA20 account not deployed`.

- [#6](https://github.com/envoy1084/devnet/pull/6) [`6d0f6fa`](https://github.com/envoy1084/devnet/commit/6d0f6fa1d2a94b18b07b92cb37e5a1bb05d27902) Thanks [@envoy1084](https://github.com/envoy1084)! - With `Bundler.alto()` or `Bundler.rundler()`, a test after a reverted test no longer waits forever for its user operation's receipt when it runs in a Vitest worker (`DevnetTest.isolated` on a slot). The bundler now catches up with a revert before the first request that reaches its URL, from any process, instead of while that request's operation waits to be bundled.

- [#6](https://github.com/envoy1084/devnet/pull/6) [`e4c8678`](https://github.com/envoy1084/devnet/commit/e4c86784612c4f7b2a32d836a8067a08998bee62) Thanks [@envoy1084](https://github.com/envoy1084)! - `ChainClock.simulateAt` and `Chain.layerCurrent` accept a union of chain names, like `Devnet.chain`: they require each named chain's service.

- [#6](https://github.com/envoy1084/devnet/pull/6) [`22122d5`](https://github.com/envoy1084/devnet/commit/22122d53f7d0d16ce46dacb64ca4e14659712419) Thanks [@envoy1084](https://github.com/envoy1084)! - `Devnet.chain(Local, name)` with a union of chain names (`"l1" | "op"`) now requires each named chain's service, so `Devnet.layer(Local)` provides it. It used to require a service no layer provided. The handle's `client` has the actions every named chain shares, so `client.extend(…)` works on it.

- [#6](https://github.com/envoy1084/devnet/pull/6) [`3fe73c1`](https://github.com/envoy1084/devnet/commit/3fe73c1e2f3f53f2a9bad33bbc94aa76ae980526) Thanks [@envoy1084](https://github.com/envoy1084)! - When `devnet up` (or any CLI command) fails because a process crashed or never became ready, the error now ends with that process's last output.

- [#6](https://github.com/envoy1084/devnet/pull/6) [`d5eecdb`](https://github.com/envoy1084/devnet/commit/d5eecdb60e5ad6bf2642d66d889cce40cbaaa4cf) Thanks [@envoy1084](https://github.com/envoy1084)! - Add the devnet option `genesisTimestamp`. `defineDevnet({ genesisTimestamp: "now", chains })` (or `Devnet.make(id, { genesisTimestamp: "now" })`) starts every fresh chain at the wall clock when the devnet starts, for code that compares times with the wall clock. Time then moves with blocks as before, and setup modules of such a devnet are never cached. A number of seconds pins every fresh chain to that time instead. The default stays 2026-01-01T00:00:00Z.

- [#6](https://github.com/envoy1084/devnet/pull/6) [`d753fdb`](https://github.com/envoy1084/devnet/commit/d753fdbb9969ec85bb4647c39900750486f7be05) Thanks [@envoy1084](https://github.com/envoy1084)! - `setupDevnet(config, { isolation, attachments })` now reaches the test workers, as the plugin's options do: `devnetTest` and `DevnetTest.isolated` follow them under either setup.

- [#6](https://github.com/envoy1084/devnet/pull/6) [`0268360`](https://github.com/envoy1084/devnet/commit/0268360821649b6111133f908cf57bb3216271bc) Thanks [@envoy1084](https://github.com/envoy1084)! - `DevnetTest.isolated` now follows the Vitest plugin's `isolation: "none"`, as `devnetTest` already did: it no longer snapshots and reverts the devnet around each test. Each test still gets its own funded `TestAccount`.

- [#6](https://github.com/envoy1084/devnet/pull/6) [`854b47e`](https://github.com/envoy1084/devnet/commit/854b47e91a939836a763a7fef7f653645be99c49) Thanks [@envoy1084](https://github.com/envoy1084)! - The Vitest plugin and `setupDevnet` now set `sequence.concurrent` to `false` in their project. A shared config with `sequence: { concurrent: true }` made every `DevnetTest.isolated` and `devnetTest` test but the first of a file fail with "concurrent tests on one devnet". Tests marked `test.concurrent` or `describe.concurrent` still fail, since tests on one slot run one at a time.

- [#6](https://github.com/envoy1084/devnet/pull/6) [`b96e3c3`](https://github.com/envoy1084/devnet/commit/b96e3c3b0bf7f5166df03509851a12542e07453d) Thanks [@envoy1084](https://github.com/envoy1084)! - The Vitest worker budget counts a slot as half a core plus a quarter per local chain and half per fork, down from one core plus a half and three quarters. Measured slots mostly wait on requests, so a two-chain declaration now gets 3 slots on a 4-core CI runner instead of 1, which ran a test suite in 14 s instead of 31 s. Pass `slots` or `budget` to keep the old count.

- [#6](https://github.com/envoy1084/devnet/pull/6) [`7367c9b`](https://github.com/envoy1084/devnet/commit/7367c9b99e72ea0f2d31bb445082828fc5949ca7) Thanks [@envoy1084](https://github.com/envoy1084)! - When a Vitest or Playwright slot fails to start, the global setup error now shows every cause and the last output of the process that crashed, such as a bundler's stack trace, and names the folder of the slot logs. The failed slot's log file keeps the same text.

## 0.0.1

### Patch Changes

- [`94d7f05`](https://github.com/envoy1084/devnet/commit/94d7f0588c439527d32375e9c8e2e8856ee0ecaf) Thanks [@envoy1084](https://github.com/envoy1084)! - A chain that listens on several `server.host` addresses without a fixed port now serves all of them on one port. anvil gave each address a port of its own, so a container reaching the chain through the bridge gateway was refused.

- [`0a5b61e`](https://github.com/envoy1084/devnet/commit/0a5b61e11778c84b8eb74c06753c50b863500f02) Thanks [@envoy1084](https://github.com/envoy1084)! - Starting a chain no longer fails now and then with `ReadinessFailed` (`config-out`): anvil can answer RPC before it writes its accounts file, and devnet now reads that file again until it is complete.

- [`7bb40bb`](https://github.com/envoy1084/devnet/commit/7bb40bb5f767318d62e34c4cb5c2ffe1fc115ab0) Thanks [@envoy1084](https://github.com/envoy1084)! - Requires `effect` and `@effect/platform-node` 4.2.1 or later.

- [`fefe026`](https://github.com/envoy1084/devnet/commit/fefe0269517010a7eb8712de5504e82bf3c66cb2) Thanks [@envoy1084](https://github.com/envoy1084)! - Initial release.
