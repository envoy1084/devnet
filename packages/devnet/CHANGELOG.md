# devnet

## 0.0.4

### Patch Changes

- [`0d50266`](https://github.com/envoy1084/devnet/commit/0d50266f2d7729a4e05b10cd7e540152b8f1f3f6) Thanks [@envoy1084](https://github.com/envoy1084)! - Fix duplicate bundles during concurrent flushes, enforce paymaster quotas across parallel requests and let
  `bundleOnReceipt` pick up an operation again after a revert.
  
  Keep snapshots local to the running devnet and release paused participants on failure. Fix concurrent clock
  advances and impersonations, stale ERC-20 layouts, Playwright teardown after reset, and relayer state leaking
  across tests. Dropped messages cannot be delivered and delivered messages cannot be dropped.

- [`695d97d`](https://github.com/envoy1084/devnet/commit/695d97d4d842103135071bfba9ba98d6f78c6e9e) Thanks [@envoy1084](https://github.com/envoy1084)! - Include the guides, TypeScript examples and generated API reference in the npm package.
  Agents can start with `AGENTS.md` or `CLAUDE.md` to find the documentation for the installed version.

## 0.0.3

### Patch Changes

- [#8](https://github.com/envoy1084/devnet/pull/8) [`6238495`](https://github.com/envoy1084/devnet/commit/6238495ecc0c7e49cd2c909cc3e63d9d35acd97f) Thanks [@envoy1084](https://github.com/envoy1084)! - With `Bundler.alto()`, user operations no longer stall after a test reverted the chain. Alto stopped confirming its bundles until the chain grew past its old height, so after three bundles `sendUserOperation` and `flush` waited for a free executor and timed out, often in tests that send many operations.

- [#8](https://github.com/envoy1084/devnet/pull/8) [`6238495`](https://github.com/envoy1084/devnet/commit/6238495ecc0c7e49cd2c909cc3e63d9d35acd97f) Thanks [@envoy1084](https://github.com/envoy1084)! - With `Bundler.alto()`, `flush` now lands every queued user operation. Before, operations from one account on several nonce keys timed out with "no receipt … within 10 seconds of sendBundleNow", because Alto puts one operation per sender in a bundle. Two flushes at once, or a flush under `bundling: "auto"` after Alto already bundled, no longer fail with "no userOps in mempool", and a flush fails at once, naming the operation, when Alto drops one.

- [#8](https://github.com/envoy1084/devnet/pull/8) [`6238495`](https://github.com/envoy1084/devnet/commit/6238495ecc0c7e49cd2c909cc3e63d9d35acd97f) Thanks [@envoy1084](https://github.com/envoy1084)! - Alto's log lines are now part of the devnet's logs (source `alto-0.7` and so on, under the chain), so a Vitest slot's log and a failing test's devnet report show them. The report now keeps the last 200 lines of each process, so anvil's request lines no longer push a bundler's out.

- [#8](https://github.com/envoy1084/devnet/pull/8) [`122cf88`](https://github.com/envoy1084/devnet/commit/122cf885111387738e5e2bf160b46626005e4f49) Thanks [@envoy1084](https://github.com/envoy1084)! - With `Bundler.alto()` or `Bundler.rundler()`, an operation sent through a bundler client of your own (any client of `chain.aa.bundler.url` that is not devnet's) now lands when the client waits for its receipt, instead of waiting forever for a `flush` it cannot call. After `setBundling("manual")`, every client's operations wait for `flush` again until the devnet reverts, so a test can still hold operations on purpose. devnet's own clients are unchanged.

- [#8](https://github.com/envoy1084/devnet/pull/8) [`86dcaad`](https://github.com/envoy1084/devnet/commit/86dcaad1a3e24d7ae01a18a7779eec025974b544) Thanks [@envoy1084](https://github.com/envoy1084)! - A slot no longer fails to start with "Unexpected end of JSON input" when it finds a lock whose owner file another process is still writing: it waits for that lock as it does for any held lock.

- [#8](https://github.com/envoy1084/devnet/pull/8) [`33e2617`](https://github.com/envoy1084/devnet/commit/33e26178a71c685f82a3c98557cba2e68e6b8dae) Thanks [@envoy1084](https://github.com/envoy1084)! - The Vitest plugin now keeps the slot logs of a run that did not pass, in `<logsDir>/<session>/`, and prints where they are. Before, it deleted them at the end of every run, so after a failure only the reports' last lines were left. A run whose tests all passed still deletes them.

- [#8](https://github.com/envoy1084/devnet/pull/8) [`240715b`](https://github.com/envoy1084/devnet/commit/240715b6b13b6033af0cbfc7fbede85e89c9262a) Thanks [@envoy1084](https://github.com/envoy1084)! - A Vitest test that times out now gets its devnet report, with the slot's log lines and the JSON-RPC calls since the test began. Before, `devnetTest` and `DevnetTest.layer` reported nothing for it. Vitest takes no annotation once a test timed out, so the report is written to `<logsDir>/reports/<file>/<test>.log`, and the path is printed, as for a failing hook.

- [#8](https://github.com/envoy1084/devnet/pull/8) [`10ecc8d`](https://github.com/envoy1084/devnet/commit/10ecc8d6d306f6e0d7b93924cfa6c07787a28c0c) Thanks [@envoy1084](https://github.com/envoy1084)! - Document two Rundler limits and their workarounds. In safe mode, Rundler 0.11 refuses the first operation of a Kernel 3.3 account with "account uses banned opcode: CREATE2", because Kernel deploys through its FactoryStaker. Use `rundler({ safeMode: false })`, Alto, or the dev bundler. Rundler checks validity windows against the wall clock and has no option to use chain time. Run tests that move the chain's clock on Alto or the dev bundler.
  
  Rundler's two refusals now end with a devnet note naming the cause and the workaround: the Kernel `CREATE2` refusal points to `rundler({ safeMode: false })`, and an expired validity window says Rundler uses the wall clock.

- [#8](https://github.com/envoy1084/devnet/pull/8) [`00955c3`](https://github.com/envoy1084/devnet/commit/00955c3bcc11569d877a40b0ae66c5bbfa7aedc5) Thanks [@envoy1084](https://github.com/envoy1084)! - A Rundler that just started or restarted no longer refuses `eth_sendUserOperation` with "should get priority fee": devnet now waits until Rundler can price an operation before using it. With `onRevert: "restart"`, each restart opens about 35 connections to the chain instead of about 130, so far fewer local ports stay in TIME_WAIT. A revert that goes back further than Rundler's block history now restarts Rundler even when no test used it, because its pool would otherwise stop following the chain.

- [#8](https://github.com/envoy1084/devnet/pull/8) [`00955c3`](https://github.com/envoy1084/devnet/commit/00955c3bcc11569d877a40b0ae66c5bbfa7aedc5) Thanks [@envoy1084](https://github.com/envoy1084)! - `Bundler.rundler()` now clears Rundler after a revert instead of restarting it (`onRevert: "clear"` is the default; `"restart"` is still available). `"clear"` used to time out once a reverted test had bundled: Rundler kept the signer's old nonce in memory, so its next bundle had a nonce gap and never mined. devnet now puts the nonce back after clearing. Without the restarts, a suite no longer runs out of local ports on macOS ("connect EADDRNOTAVAIL") when run twice in a row.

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
