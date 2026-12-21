# devnet

## 0.0.6

### Patch Changes

- [#15](https://github.com/envoy1084/devnet/pull/15) [`4cee340`](https://github.com/envoy1084/devnet/commit/4cee340b22d9d1aa49fa70c31c7e082067c0cb9b) Thanks [@envoy1084](https://github.com/envoy1084)! - `capture`'s CCIP-Read replay now fails closed. Recorded answers are keyed by gateway URL, sender and calldata, and a lookup with no recorded answer fails with a `DevnetError` whose new reason `GatewayUnrecorded` names its URLs, sender and calldata, before any request leaves the process. It used to reach the network. `ccipRead: { network: true }` restores that, and `ccipRead: { anySender: [url] }` matches a gateway that answers by calldata alone, such as a DNSSEC oracle, whatever contract asks. `l1.capture.ccipRead` applies the same rules to a client of your own, and `chain.use` now fails with a `DevnetError` found in a viem error's cause chain instead of wrapping it.

- [#15](https://github.com/envoy1084/devnet/pull/15) [`bad21bd`](https://github.com/envoy1084/devnet/commit/bad21bd87a111635053732ffeb0ec8ce4944e009) Thanks [@envoy1084](https://github.com/envoy1084)! - The `aa` module's `bundler.client()` on the dev bundler now prices operations at the bundler's own quote (`pimlico_getUserOperationGasPrice`), not at twice the node's fee estimate. anvil's estimate always tips 1 gwei, so on a chain with L2-like fees an operation paid about 2 gwei per gas instead of the chain's fees.

- [#15](https://github.com/envoy1084/devnet/pull/15) [`31e3d03`](https://github.com/envoy1084/devnet/commit/31e3d03f534ac3b4bb4bdbe5af115075b4c9b4dc) Thanks [@envoy1084](https://github.com/envoy1084)! - Setup and `send` now work on chains with L2-like fees, such as `evm: { baseFee: Units.Wei(1_000_000n) }` or `evm: { disableMinPriorityFee: true }`. anvil fills a transaction's tip with a fixed 1 gwei but its fee cap with its gas price, so the `aa` module's setup failed with viem's `TipAboveFeeCapError`. A transaction sent without fees now tips the node's own tip (its gas price over the pending base fee) and caps its fee at twice the pending base fee plus that tip. Fees you pass are kept.

- [#15](https://github.com/envoy1084/devnet/pull/15) [`6586030`](https://github.com/envoy1084/devnet/commit/65860305bb3523f303743d3b480e3fea28469619) Thanks [@envoy1084](https://github.com/envoy1084)! - `Module.serve(app, { requestLog: true })` records the method and path of every request the server serves, and `Module.servedRequests(url)` reads them over HTTP from any process, so a test can count what a module's gateway or mock API was asked.

- [#15](https://github.com/envoy1084/devnet/pull/15) [`bf33051`](https://github.com/envoy1084/devnet/commit/bf33051c8eab25c6a44cdd5d1ca8312bee2baf7a) Thanks [@envoy1084](https://github.com/envoy1084)! - Publish declarations and modules from your own package. `Devnet.Devnet`, `Chain.Declaration`, `SetupModule.SetupModule`, `SetupModule.Factory`, `SetupModule.Ref`, `Module.Module` and `Module.Contribution` are now interfaces declared in their public modules, so the `.d.ts` that TypeScript emits for a declaration or a module factory imports `devnet/effect` instead of `devnet/effect/internal/*`, which devnet's exports close. `Chain.OpL1Contracts` is public. The `feeds` module's data keeps its name in emitted declarations instead of spelling out the aggregator ABI. The setup module guide shows how to name a module's data, so a published declaration does not repeat each contract's ABI.

- [#15](https://github.com/envoy1084/devnet/pull/15) [`6975b6c`](https://github.com/envoy1084/devnet/commit/6975b6c1142ae75966cd7c71d8e505f1bac46842) Thanks [@envoy1084](https://github.com/envoy1084)! - Add Safe support without ERC-4337. The new `devnet/modules/safe` module, `safe({ chains, versions: ["1.4.1", "1.3.0"] })`, deploys each version's singleton, L2 singleton, proxy factory, MultiSend, MultiSendCallOnly, compatibility fallback handler, SignMessageLib and CreateCall at their canonical addresses, typed under `chain.safe[version]`. It is a module of its own so that only programs that import it type-check the Safe ABIs. `chain.safeWallet({ owners, threshold, autoExecute })` deploys a Safe and serves a wallet that acts as Safe{Wallet} over WalletConnect: `eth_sendTransaction` and `wallet_sendCalls` answer with a `safeTxHash`, owners `confirm`, and proposals `execute` through `execTransaction`. `createSafeWallet` in `devnet/viem` builds the same wallet over any viem client.

- [#15](https://github.com/envoy1084/devnet/pull/15) [`d5a8631`](https://github.com/envoy1084/devnet/commit/d5a863174d6c3bb0c8e32e8b4f9cb8308597d055) Thanks [@envoy1084](https://github.com/envoy1084)! - `chain.wallet(...).requests` (and `createDevnetWallet`'s) is now a live read-only array, so `const { requests } = l1.wallet(account)` taken before a send shows the requests made after it. It was a copy taken when read.

- [#15](https://github.com/envoy1084/devnet/pull/15) [`b23453e`](https://github.com/envoy1084/devnet/commit/b23453e3c42c858a866b50f708cca3579c32cfab) Thanks [@envoy1084](https://github.com/envoy1084)! - `withChainIds` (and `Devnet.withChainIds`) takes a `cache` option that replaces the source declaration's, so a copy on chain id 1 can keep full block history: `withChainIds(Mainnet, { l1: 1 }, { id: "indexed", cache: { kind: "full" } })`. The other options are kept.

## 0.0.5

### Patch Changes

- [#13](https://github.com/envoy1084/devnet/pull/13) [`7dca37c`](https://github.com/envoy1084/devnet/commit/7dca37c2857d3ea3d5cf340eca40881bad9df3db) Thanks [@envoy1084](https://github.com/envoy1084)! - Type `aa.bundler` and `aa.paymaster` from the `aa` options. With the default bundler and paymaster (or any bundler declaration and paymaster options) they are no longer `| undefined`, so `l1.aa.bundler!` loses its `!`; `bundler: "none"` and `paymaster: false` type them `undefined`. `AaContribution` takes two new type parameters for this, defaulting to the previous wide types, and `BundlerOf` and `PaymasterOf` derive them from the options.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`ec5a3e7`](https://github.com/envoy1084/devnet/commit/ec5a3e71c0ba7c0d9a8528046f3f384f1c022a47) Thanks [@envoy1084](https://github.com/envoy1084)! - `canonical` installs ERC-6492's UniversalSigValidator at `0x164af34fAF9879394370C7f09064127C043A35E9`, its address on
  mainnet, Base and OP Mainnet, as `canonical.universalSigValidator`. Contracts that check signatures of accounts not
  deployed yet, such as ENS's reverse registrars, call it there. The chain's viem `contracts.erc6492Verifier` points at
  it, so `verifyHash` and `verifyMessage` use it. It is in the default `include`; the runtime code is mainnet's, and
  its source and CC0-1.0 license are in `THIRD_PARTY_NOTICES.md`.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`605a0be`](https://github.com/envoy1084/devnet/commit/605a0bef050dbcded21d4240cdcd7dafdd5d6a7e) Thanks [@envoy1084](https://github.com/envoy1084)! - Make `devnet capture` warn when a captured state does not start at the fork block's time. A copy whose clock differs from its source fails time-dependent checks (signatures, DNSSEC windows) that passed on the source. The run now compares the dumped state's block timestamp, counted back to the chain's first block, with the fork block's, and names both and the `genesisTimestamp` to set. The capture's `source` data gains the fork block's `timestamp`. `Source.state` documents that `genesisTimestamp` does not apply to a chain started from a state.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`11ac01f`](https://github.com/envoy1084/devnet/commit/11ac01ffb288a909aa4a309e35b51b891bb77add) Thanks [@envoy1084](https://github.com/envoy1084)! - `capture` takes a read script, `reads: ({ client, transport, ccipRead }) => …`, run once against the fork: every
  `eth_call` it sends becomes a sample, so the copy holds every slot your own code reads and each call is verified on
  the copy. `samples` is now optional. With `ccipRead: true` the script's CCIP-Read gateway answers are stored with the
  capture (`l1.capture.gateways`) and the chain's clients answer those lookups themselves; `l1.capture.ccipRead` is
  viem's `ccipRead` option for a client of your own. The devnet chain client now has a `ccipRead` object of its own,
  which changes nothing until a module installs answers.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`a7cea61`](https://github.com/envoy1084/devnet/commit/a7cea61d04c4b2ab56bc7bd8dfab24ed22498fce) Thanks [@envoy1084](https://github.com/envoy1084)! - Add `account` to a setup module's `ctx.deploy` with `salt: "none"`: the CREATE is sent from that key, so a constructor
  that stores `msg.sender` sees it, and the contract is recorded as a module contract like any other deploy.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`b7342c0`](https://github.com/envoy1084/devnet/commit/b7342c0e878f7067b6aaecd9a6ba0daae4a035b8) Thanks [@envoy1084](https://github.com/envoy1084)! - Add `isolate: true` to `DevnetTest.layer`: each test of the block runs between a snapshot and a revert, with a funded
  `DevnetTest.TestAccount` (`fund` sets the amount). It replaces a nested
  `it.layer(DevnetTest.isolated(D), { buildPerTest: true })`. Without it, the block's tests share the devnet's state, as
  before.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`2cebce6`](https://github.com/envoy1084/devnet/commit/2cebce6e1d89e6346b65d9753953631ff83f2a3c) Thanks [@envoy1084](https://github.com/envoy1084)! - Add `Devnet.withChainIds` (and `withChainIds` from `devnet`): derives a declaration that runs some chains on other
  chain ids, with the same chains, modules and options, such as `withChainIds(Local, { l1: 1 })` for an indexer that
  only serves chain 1. The result has its own identifier (`id`, by default `local@l1-1`), so its Vitest slots, cached
  layers and derived accounts are its own. The other chains keep the ids they resolved to.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`f54e6ae`](https://github.com/envoy1084/devnet/commit/f54e6ae94cf0e4c823785f4eec4b763ace04a9e8) Thanks [@envoy1084](https://github.com/envoy1084)! - Accept a directory as a setup module input: `inputs: { src: { directory, include } }` hashes the relative path and
  contents of every file the `include` globs match, so a new or edited helper file rebuilds the module's cached layer.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`0acf142`](https://github.com/envoy1084/devnet/commit/0acf142192faf35452ef23a3b3a4a92632f1e313) Thanks [@envoy1084](https://github.com/envoy1084)! - The error for a setup module enabled twice under one name now says to rename the second with `.as(newName)`, at the
  type level and at runtime. The setup module guide shows one module enabled twice with different options and chains.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`58c1a49`](https://github.com/envoy1084/devnet/commit/58c1a49d3eb7cdbca07bf0958d3078bb0c579673) Thanks [@envoy1084](https://github.com/envoy1084)! - Add `chain.wallet(account, options)` to both chain handles, and `createDevnetWallet` to `devnet/viem`: an EIP-1193
  wallet that serves EIP-5792 (`wallet_sendCalls`, `wallet_getCallsStatus`, `wallet_getCapabilities`,
  `wallet_showCallsStatus`), which anvil does not. viem's `sendCalls` and `waitForCallsStatus` run against it
  unchanged. `atomic` runs each bundle inside an `evm_snapshot` and reverts it when a call fails, `paymaster` reports
  `paymasterService`, `chainId` changes the reported chain, and `rejectAfter` rejects every send after the n-th.
  
  The Playwright wallet takes the same `atomic` and `paymaster` options. Its bundles now stop at the first failing
  call and report status 600, 500 or 400 instead of rejecting `wallet_sendCalls`, and it answers
  `wallet_showCallsStatus`.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`4b8717d`](https://github.com/envoy1084/devnet/commit/4b8717d6c6da18338a978cebb9a1278d1e087764) Thanks [@envoy1084](https://github.com/envoy1084)! - Start Vitest projects faster. Importing devnet no longer derives the Tempo node's dev keys (about 110 ms in the main process and in every test file's worker). The plugin starts every slot at once; slots after the first wait only for the first slot's setup modules, so a cold cache still runs setup once. A cached setup reads and checks only the layer it loads, and state files compress on the thread pool, so slots no longer take turns. A startup timeout now names slot 2 by the startup steps it waits on instead of "not begun, waits for slot 1".

- [#13](https://github.com/envoy1084/devnet/pull/13) [`a386fd8`](https://github.com/envoy1084/devnet/commit/a386fd8f6d7faaf627e655a8de0f0338b87407c6) Thanks [@envoy1084](https://github.com/envoy1084)! - Add `cache: { kind: "full" }` to `Devnet.make` and `defineDevnet`: each setup module layer keeps every block,
  transaction and receipt, so on a chain started from the cache `eth_getLogs` from block 0 returns the setup's events
  and indexers see its history. Isolated copies start from a full baseline too. The default (`"accounts"`) keeps the
  slim layers and their keys.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`129b497`](https://github.com/envoy1084/devnet/commit/129b49719ddc66e7f97b7d80b4ceb0aace8ee7d4) Thanks [@envoy1084](https://github.com/envoy1084)! - The Vitest plugin now loads a declaration that reads its files by `new URL("…", import.meta.url)` in a jsdom or
  happy-dom project. Before, Vite's browser transform rewrote those URLs into served ones, and importing the
  declaration failed with `The URL must be of scheme file`. The plugin keeps them file URLs in the declaration and the
  modules it imports; the test's own modules are transformed as before.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`4b6349a`](https://github.com/envoy1084/devnet/commit/4b6349a1c79fed37339ab7e1de0d13114489b1f5) Thanks [@envoy1084](https://github.com/envoy1084)! - Read responses of any size from devnet's own nodes. `anvil_dumpState` on a chain holding more than 10 MiB of state failed with viem's `ResponseBodyTooLargeError`; the chain transport, the capture fork, Docker engine setup and the Playwright wallet now send `maxResponseBodySize: false`.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`320b760`](https://github.com/envoy1084/devnet/commit/320b7609fff3e9c3781947ac23a20521ba655a19) Thanks [@envoy1084](https://github.com/envoy1084)! - Honor `interval` in `Chain.Handle.mine({ blocks, interval })` and the Promise `mine`. anvil stamped the blocks with the chain's `timestampInterval` and ignored the one given, so `mine({ blocks: 2, interval: 120 })` on an OP chain moved 4 seconds. The blocks are now `interval` seconds apart on every family, and the chain's own interval applies again afterwards. Without `interval`, blocks are the chain's `timestampInterval` apart, as before.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`5485af6`](https://github.com/envoy1084/devnet/commit/5485af692212202b074fe3009bd1ee22793f34d0) Thanks [@envoy1084](https://github.com/envoy1084)! - Add `Module.serve(app, { host, port })`: serves an Effect HTTP app in this process until the scope closes and returns
  its URL, so a process module's `start` can serve a gateway or a mock API that stops with the devnet.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`b10b1c1`](https://github.com/envoy1084/devnet/commit/b10b1c195b17dd28478e4ef4de4976a3b2daf386) Thanks [@envoy1084](https://github.com/envoy1084)! - The Vitest plugin's default `startupTimeout` now grows with the slot count: 60 seconds plus 15 for each slot after the
  first. When the start times out, the error names each slot still starting and the startup steps it waits on
  (`slot 1: waiting on setup:l1`, `slot 2: not begun, waits for slot 1`). The Playwright host reports the same.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`3102850`](https://github.com/envoy1084/devnet/commit/3102850f7cb0dca6b2e73e2fa41ba9f281df6885) Thanks [@envoy1084](https://github.com/envoy1084)! - Name the missing layer when `Devnet.chain`, `Devnet.module` or `Devnet.tag` is used without it. Yielding one outside `Devnet.layer(D)` died with Effect's bare `Service not found: devnet/Chain/<id>/<chain>`; it now dies with a `DevnetError` whose new `NotProvided` reason says `Devnet.chain(Mainnet, "l1") of devnet "ens-mainnet" is not provided: provide Devnet.layer(Mainnet), or run the test in DevnetTest.layer(Mainnet)`.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`80093e3`](https://github.com/envoy1084/devnet/commit/80093e3caa0c26b65d9cd8383b0f7090bd2c8c21) Thanks [@envoy1084](https://github.com/envoy1084)! - Move one chain's time. `devnet.clock.advance(span, { chain })` and `warp(to, { chain })`, `ChainClock.advance(D, span, { chain })` and `ChainClock.warp(D, to, { chain })` move that chain alone, and every chain handle has a `clock` (`now`, `advance`, `warp`) for its own chain, in the Effect and Promise APIs. Moves of every chain still align them; a chain moved alone stays ahead until the next one.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`ec8b894`](https://github.com/envoy1084/devnet/commit/ec8b8941f3f203cd5c53dd1d9da2d47f8908a45a) Thanks [@envoy1084](https://github.com/envoy1084)! - A setup module helper that returns a plain value, such as a selector (`fixtures.where(tags)`, `tokens.units`), now
  returns that value on the Effect handle too, instead of an effect: the same shape as on the Promise handle and in
  the module's own code. Helpers returning Promises still become effects, and every helper runs when it is called.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`e09f517`](https://github.com/envoy1084/devnet/commit/e09f5177fd9eb0fa79ad05c07abe6ef1885ef2e5) Thanks [@envoy1084](https://github.com/envoy1084)! - Resolve the `safe` and `finalized` block tags on a chain loaded from a state. anvil puts them 32 and 64 blocks behind the head, which a slim state does not keep, so they returned `null` and indexers waiting for them stalled. devnet now starts anvil with `slotsInAnEpoch: 0` (`Anvil.defaults.slotsInAnEpoch`), so both name the latest block; `anvil: { chain: { slotsInAnEpoch: 32 } }` restores anvil's depth.

- [#13](https://github.com/envoy1084/devnet/pull/13) [`c0152f7`](https://github.com/envoy1084/devnet/commit/c0152f732ae28327095f115b349988008e3ff55d) Thanks [@envoy1084](https://github.com/envoy1084)! - `devnet state build` takes several declarations in one run (`--export Mainnet,Sepolia`), built in order into one
  cache directory. `--force` deletes the directory once, before the first, so every export's layers stay. The new
  `--determinism` builds every layer twice in fresh directories and fails when a file differs.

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
