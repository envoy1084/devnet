# devnet

Local blockchain environments for [viem](https://viem.sh), built on [Effect](https://effect.website).

`devnet` starts and manages local chains (anvil), account-abstraction infrastructure (EntryPoints,
bundlers, a paymaster) and Tempo, and hands you plain viem clients, transports and chains. The core
is written in Effect; most users work with the Promise API at the package root, and Effect users
import from `devnet/effect`.

> [!WARNING]
> `devnet` is under active development. The current release contains the Promise API, the Effect
> runtime (declaring and starting multi-chain devnets, process modules, manifests) and the viem
> layer, snapshots, the devnet clock and funding; setup modules and test-runner integrations are on the way.

## Install

```sh
pnpm add -D devnet effect @effect/platform-node viem
```

`effect`, `@effect/platform-node` and `viem` are peer dependencies: install them next to `devnet`.

## Installing anvil

devnet runs [anvil](https://getfoundry.sh) 1.10.1 or newer. Install it with Foundry:

```sh
curl -L https://foundry.paradigm.xyz | bash
foundryup --install v1.10.1
```

devnet looks for anvil in this order and uses the first one it finds:

1. a path you pass explicitly;
2. `DEVNET_ANVIL_BINARY`;
3. Foundry's install directory: `$FOUNDRY_DIR/bin`, then `~/.foundry/bin`;
4. `PATH`;
5. a download of the pinned release, only when `DEVNET_DOWNLOAD=1`. The archive's sha256 is checked
   against a digest pinned in devnet, and the binary is kept in `DEVNET_CACHE_DIR` (default
   `$XDG_CACHE_HOME/devnet`, then `~/.cache/devnet`).

An older anvil fails with the command that installs a supported one. Rundler follows the same rules
with `DEVNET_RUNDLER_BINARY`.

## Anvil options

Every option of anvil 1.10.1 is typed in `AnvilOptions`, grouped by what it controls, with units that
cannot be mixed up (`Units.Seconds`, `Units.Millis`, `Units.Ether`, `Units.Wei`):

| Group           | Options                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `server`        | `port`, `host`, `cors`, `noRequestSizeLimit`, `ipc`, `cachePath`, `configOut`, `threads`, `profile`                                                                            |
| `accounts`      | `count`, `balance`, `mnemonic` (phrase, random or seed), `derivationPath`, `fund`, `autoImpersonate`                                                                           |
| `chain`         | `id`, `hardfork`, `genesis`, `genesisTimestamp`, `genesisNumber`, `slotsInAnEpoch`                                                                                             |
| `mining`        | `coalesce` (default), `auto`, `manual` or `interval`, plus `order` and `maxTransactions`                                                                                       |
| `fork`          | set through `Source.fork`                                                                                                                                                      |
| `state`         | `path` or `load`/`dump`, `interval`, `preserveHistorical`, `pruneHistory` or `maxPersistedStates`, `transactionBlockKeeper`                                                    |
| `evm`           | `gasLimit`, `txGasLimit`, `gasPrice`, `baseFee`, `disableMinPriorityFee`, `codeSizeLimit`, `memoryLimit`, `stepsTracing`, `disableCreate2Deployer`, `disablePoolBalanceChecks` |
| `tempo`, `base` | the network-specific options                                                                                                                                                   |
| `logging`       | `verbosity`, `quiet`, `format`, `color`, `printTraces`, `disableConsoleLog`                                                                                                    |

Combinations anvil rejects do not type-check (two mnemonic sources, a fork block and a fork
transaction) or fail before anvil starts with an `InvalidConfig` error naming the option.

devnet's defaults keep tests deterministic, and each can be overridden:

- `--port 0` (anvil picks a free port, which devnet reads back), `--host 127.0.0.1`, `--threads 1`;
- an explicit hardfork (anvil's own default changes between releases);
- genesis at 2026-01-01T00:00:00Z and a fixed block interval, so block `n` is at genesis plus `n`
  intervals;
- automine with a 20 ms coalescing window, so transactions sent together usually share a block (under
  heavy load they can span two; tests that assert exact blocks use `mining: { mode: "manual" }`);
- a zero base fee (except on Tempo), no request-size limit, no colour.

`extraArgs` passes anything else to anvil. A flag devnet already emits is rejected in every spelling
(`--port`, `-p`, `-p0`, `--port=1`, aliases), because anvil rejects repeated flags; set the option
instead. `pnpm anvil-flags` checks devnet's flag table against `anvil --markdown-help`.

## Families and hardforks

A chain's family decides anvil's network and the hardforks it accepts:

| Family     | anvil                              | `"mainnet"` hardfork |
| ---------- | ---------------------------------- | -------------------- |
| `ethereum` | default network                    | `bpo2`               |
| `opStack`  | `--network optimism`               | `karst`              |
| `base`     | `--network base` (release builds)  | `denim`              |
| `tempo`    | `--network tempo`                  | `T14`                |
| `monad`    | `--network monad` (release builds) | `MonadTen`           |
| `celo`     | `--celo`                           | `bpo2`               |

Hardforks are typed per family (`prague` is not an OP Stack hardfork), accept aliases (`pectra`,
`fusaka`), and `"mainnet"` resolves to the fork the network's main chain runs, from a table versioned
with anvil. `latest` is rejected.

### Presets

`Chain.preset(Family.presets.<name>, options)` (`preset` in `devnet`) declares a real chain: its chain
id, viem chain and the hardfork active on its mainnet, with the source of that pin in `preset.source`.
`options.hardfork` overrides the pin with a hardfork of the same family.

| Preset       | Family     | Pin      | Caveats                                                                 |
| ------------ | ---------- | -------- | ----------------------------------------------------------------------- |
| `unichain`   | `opStack`  | `karst`  |                                                                         |
| `ink`        | `opStack`  | `karst`  |                                                                         |
| `worldchain` | `opStack`  | `karst`  |                                                                         |
| `mantle`     | `opStack`  | `karst`  | MNT is not the gas token; Osaka's EVM on OP rules up to Jovian          |
| `linea`      | `ethereum` | `osaka`  | its own precompiles and system contracts are not emulated               |
| `scroll`     | `ethereum` | `osaka`  | same                                                                    |
| `bnb`        | `ethereum` | `osaka`  | same                                                                    |
| `polygon`    | `ethereum` | `osaka`  | same                                                                    |
| `avalanche`  | `ethereum` | `cancun` | same                                                                    |
| `arbitrum`   | `ethereum` | `osaka`  | fork only (`source: fork({ url })`); ArbSys and ArbGasInfo not emulated |

Pins are as of December 2026. A preset's own caveats are logged as warnings once per chain when it
starts. Declaring `arbitrum` without a fork source is a type error, and throws when the devnet is
declared.

## Sources

A chain starts from `Source.empty()`, a genesis (`Source.genesis({ path })` or `({ json })`), a saved
state (`Source.state(path)`; `.json.gz` files are decompressed first, since anvil reads plain JSON
only), or a fork (`Source.fork({ url, blockNumber })`, with `state` to load a dump on top). Fork URLs
and headers stay `Redacted` and are removed from anvil's logs and devnet's errors. anvil reads the chain
id from the first fork URL only, so that one must be reachable; anvil has no environment form for fork
URLs, so they appear on its command line.

## Promise API

```ts
import { createDevnet, defineDevnet, ethereum, isDevnetError, opStack } from "devnet"

const Local = defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })

await using devnet = await createDevnet(Local)

await devnet.op.setBalance({ address: "0x…", value: 10n ** 18n })
const block = await devnet.op.client.getBlockNumber() // a real viem client
const { receipt } = await devnet.op.send({ to: "0x…", value: 1n })
```

- **Chains** are members of the handle (`devnet.op`, the same object as `devnet.chains.op`). Each has
  its viem `client` (signing with the first dev account), `chain`, `rpcUrl`, `accounts`, and the verbs
  `mine`, `setBalance`, `dealErc20`, `send`, `impersonate` (an `AsyncDisposable`: `await using
  whale = await devnet.op.impersonate({ address })`), `use`, `status`, `restart` and `logs`.
- **Stopping.** Leaving an `await using` block, or `devnet.stop()`, stops every process; `stop()` is
  idempotent. Calls in flight and later calls reject with a `DevnetError` whose reason is
  `Disposed`, and the clients refuse requests (`ClientClosedError`) without sending them, so nothing
  reaches a port another process may reuse.
- **Errors.** Every rejection is an `Error`: a `DevnetError` from devnet (`isDevnetError(error)`,
  then `error.reason._tag`, such as `ContractReverted` or `ForkUnavailable`), or viem's own errors
  from the client. A startup failure rejects from `createDevnet` and leaves no process running.
- **Cancellation.** Every async member takes `{ signal }` last and rejects with `signal.reason` when it
  aborts, as `fetch` does. `createDevnet`'s `signal` cancels startup only.
- **Signals.** While a devnet is running, SIGINT and SIGTERM stop it and then end the process with the
  same signal (a second Ctrl-C exits at once). Pass `handleSignals: false` to handle them yourself.
- **Logs.** `devnet.logs({ chain })` and `devnet.op.logs()` are async iterables: they end when the
  devnet stops, reject with `signal.reason` on abort, and `break` releases them.
- **Options.** `createDevnet(Local, { dataDir, concurrency, logLevel, signal, handleSignals })`;
  `logLevel` is `"warn"` by default. A devnet whose modules need services of their own is started
  with `Devnet.layer` from `devnet/effect` instead (a type error says so).

Every member is the Effect API behind a Promise:

| Promise (`devnet`)                             | Effect (`devnet/effect`)                          |
| ---------------------------------------------- | ------------------------------------------------- |
| `defineDevnet(record)`                         | `Devnet.define(record)`, `Devnet.make(id).add(…)` |
| `await createDevnet(D)`                        | `Devnet.layer(D)`                                 |
| `devnet.op`                                    | `yield* Devnet.chain(D, "op")`                    |
| `devnet.op.setBalance(p)`, `send(r)`, …        | `op.setBalance(p)`, `op.send(r)`, …               |
| `devnet.op.impersonate(p)` (`AsyncDisposable`) | `op.impersonate(p)` (scoped)                      |
| `devnet.logs()` (`AsyncIterable`)              | `devnet.logs` (`Stream`)                          |
| `devnet.manifest()`                            | `Devnet.describe(D)`                              |
| `devnet.stop()`                                | closing the layer's scope                         |

## Modules

A **setup module** prepares chain state with ordinary code: `setup` runs once on each chain it lists and
returns data; `expose` turns the data into helpers. The outputs appear on the chains the module lists:

```ts
import { createDevnet, defineDevnet, ethereum, module } from "devnet"

const tokens = module({
  name: "tokens",
  chains: ["l1", "app"],
  setup: async (ctx) => ({
    USDC: await ctx.deploy({ label: "USDC", artifact: await ctx.artifact.foundry({ contract: "Token" }) })
  })
})

const vault = module({
  name: "vault",
  chains: ["app"],
  dependsOn: [tokens],
  setup: async (ctx) => ({
    vault: await ctx.deploy({ label: "vault", artifact: Vault, args: [ctx.modules.tokens.USDC.address, owner] }),
    fee: 30n
  }),
  expose: (ctx, data) => ({ totalAssets: () => data.vault.read.totalAssets() })
})

await using devnet = await createDevnet(
  defineDevnet({ chains: { l1: ethereum(), app: ethereum() }, modules: [tokens, vault] })
)
await devnet.app.vault.totalAssets() // a helper
await devnet.app.contracts.vault.read.fee() // every labelled contract, as a viem contract
devnet.app.vault.fee // the data itself
```

- **Determinism.** `deploy` uses CREATE2 with a salt from the module's name and the label, so an address
  never moves when another module is added (`salt: "none"` deploys with CREATE from the module's own
  deployer, `ctx.accounts.deployer`). Under CREATE2, `msg.sender` in a constructor is the CREATE2
  factory: pass owners explicitly. Sends default to the deployer and are serialised per sender, so
  `Promise.all` in a setup never races a nonce. Setup runs with automine on and the chain's mining mode
  back afterwards; `ctx.clock` is chain time, and before the baseline every chain catches up with the
  latest one.
- **Data** must be JSON-safe (bigints and contract references allowed): it is cached with the chain's
  state and sent to workers. A function, a `Date` or a `Map` fails with the path (`data.at is a Date`).
  Contract labels are unique per chain. Helpers take precedence over data fields of the same name.
- **expose** runs in every process that uses the devnet, so it reads and never writes. Helpers may
  return Promises or effects; the Effect handle runs Promise helpers as effects (`DevnetError` on
  rejection) and the Promise handle runs Effect helpers as Promises.
- **Reusable modules**: `defineModule({ name, identifier, version, options: Schema, setup, expose })`
  returns a factory (`tokens({ chains: ["app"], symbols: ["USDC"] })`) whose options are decoded where
  it is called, and a `ref` for `dependsOn`; `optional(ref)` marks a dependency that may be missing.
  Effect: `SetupModule.make` and `SetupModule.define` (whose `start` half runs a process in every
  devnet that starts, like a process module).
- **Caching.** Each module on each chain is a layer of state in `.devnet/cache`, keyed by the layer
  before it, the module's identifier, name, `version` (for an inline module, the text of `setup`) and
  options, the chain's declaration and the anvil version; the files setup read (artifacts,
  `ctx.readFile`) are checked again on every run. The second run starts from the cache and runs no
  setup; editing one module rebuilds it and the layers after it. `DEVNET_CACHE=frozen` (CI, with the
  cache restored) fails on a missing or stale layer instead of building; `off` disables it. Forks
  are cached only with a pinned `blockNumber`, and keyed by chain id and block, never by URL.
- **Workers** (`layerAttach`, `attachDevnet`) and isolated devnets load the modules' data from the
  manifest and run `expose`; they never run setup.

## Built-in modules

Four setup modules ship with devnet, each in its own file so a bundler keeps only the ones you import:

```ts
import { canonical } from "devnet/modules/canonical"
import { capture } from "devnet/modules/capture"
import { feeds } from "devnet/modules/feeds"
import { tokens } from "devnet/modules/tokens"

const Local = defineDevnet({
  chains: { l1: ethereum(), op: opStack({ parent: "l1" }) },
  modules: [
    canonical({ chains: ["l1", "op"] }),
    tokens({ chains: ["l1", "op"], tokens: { USDC: { decimals: 6 }, DAI: { decimals: 18 } } }),
    feeds({ chains: ["op"], feeds: { "ETH/USD": { decimals: 8, answer: 3000_00000000n } } })
  ]
})

await devnet.op.tokens.fund(alice, { USDC: devnet.op.tokens.units("USDC", "100") }) // no transaction
await devnet.op.feeds.setPrice("ETH/USD", 2500_00000000n) // no block
await devnet.op.feeds.stale("ETH/USD", "2 hours")
```

- **`canonical`**: the CREATE2 deployer, Multicall3, Permit2, WETH and the Safe singleton factory at
  their canonical addresses, written in place when the address is empty (no transaction, no block),
  their code hash checked where code already exists (`onExisting: "keep"` accepts any).
  `install: "presigned"` sends the canonical pre-EIP-155 deploys of Multicall3 and the CREATE2
  deployer instead (anvil 1.10.1 accepts them). WETH is Solady's, ABI- and event-compatible with
  WETH9 (which is GPL), at `0x4200…0006` on OP Stack and Base chains. `client.multicall` works.
- **`tokens`**: mock ERC-20s (Solady's ERC20 with EIP-2612 `permit` and open `mint`/`burn`) deployed
  by CREATE2, or existing tokens adopted by `address`. `fund` and `approve` write storage directly
  (a mock's `totalSupply` stays the sum of balances); `transfer` sends from a local account or an
  impersonated address; `mint`/`burn` send transactions; `balances` and `units` read and convert.
- **`feeds`**: Chainlink `AggregatorV3Interface` mocks with a fixed storage layout (documented in the
  module), so `setPrice`, `touch`, `stale`, `pause` and `resume` write storage on chain time; `emit:
  true` sends `setAnswer` for tests that watch events. `address` puts a feed at a real feed's
  address; `sequencer` adds an L2 sequencer-uptime feed. Feeds go stale when the clock advances.
- **`capture`**: forks a chain at a pinned block during setup, traces sample calls with
  `prestateTracer`, copies the code and storage they read to the same addresses, runs `install`, and
  checks that each sample answers as on the source (`CaptureMismatch` names the one that does not).
  The fork stops after setup, the result is cached (keyed by block and samples, never the URL), and
  `runCapture` does the same into a running chain.

### Bytecode and licenses

devnet's own contracts (`packages/devnet/contracts`, a Foundry project with a vendored Solady
subset) and the third-party runtime code it ships (Multicall3, Permit2, the Safe singleton factory,
the CREATE2 deployer, as data with source, commit, license and code hash) become the generated
`src/modules/internal/*/bytecode.ts` files and `THIRD_PARTY_NOTICES.md` through
`pnpm bytecode`. `pnpm bytecode --check` (in CI) recompiles and fails on any drift;
`pnpm bytecode --fetch <id> --rpc-url <url>` refreshes one entry from a live chain. The same command
regenerates the test fixtures in `test/fixtures/contracts`.

The package is Apache-2.0; the third-party bytecode it ships keeps its own license, as separate data
files reachable only from the modules that install it:

| Bytecode                                                                                | License        | Module            |
| --------------------------------------------------------------------------------------- | -------------- | ----------------- |
| Multicall3, Permit2, Safe singleton factory, CREATE2 deployer                           | MIT, Unlicense | `canonical`       |
| EntryPoints v0.6–v0.9, SenderCreators, SimpleAccount, Simple7702, EntryPointSimulations | GPL-3.0        | `aa`, dev bundler |
| Safe 1.4.1, Safe4337Module, SafeModuleSetup                                             | LGPL-3.0       | `aa`              |
| Safe7579 adapter and launchpad, ERC-7484 registry                                       | GPL-3.0        | `aa`              |
| Kernel 3.3, its ECDSA validator and FactoryStaker; Pimlico's singleton paymasters       | MIT            | `aa`              |

Each entry names its source at a pinned commit (the corresponding source, GPL-3.0 §6(d)), and
`LICENSES/` has every license text.

## Account abstraction

`aa` installs ERC-4337 on a chain and starts what tests send through: EntryPoints v0.6–v0.9, the
selected accounts, a dev bundler and a mock ERC-7677 paymaster, on one local server per chain.

```ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"

const Local = defineDevnet({
  chains: { l1: ethereum() },
  modules: [aa({ chains: ["l1"], accounts: ["simple", "simple7702", "kernel@3.3", "safe@1.4.1"] })]
})
await using devnet = await createDevnet(Local)

const account = await devnet.l1.aa.accounts.kernel({ owner })
const { receipt } = await devnet.l1.aa.sendUserOperation({ account, calls: [{ to, value }], sponsor: true })
```

- **Contracts**: every contract is its real deploy, replayed from public CREATE2 calldata at its
  canonical address, once per chain fingerprint and cached; an address that already has code (a
  fork, a loaded state) is kept. Kernel's factory is approved and staked on its FactoryStaker.
- **Accounts**: `simple` (every EntryPoint; native, checked against permissionless), `simple7702`
  (v0.8, v0.9), `kernel@3.3` (v0.7, also as an EIP-7702 delegate), `safe@1.4.1` (v0.6, v0.7) and
  `safe7579` (v0.7). A selection an account cannot use is a type error and throws. Kernel and Safe
  use `permissionless` (an optional peer: `pnpm add -D permissionless`; `PackageMissing` otherwise).
- **`sendUserOperation`**: signs the EIP-7702 authorization an undelegated 7702 account needs,
  flushes the bundler, waits for the receipt and fails with `UserOperationReverted` (the revert
  decoded when devnet knows the ABI) unless `allowFailure`. `gas` fixes the limits, skipping
  estimation. `deploy(account)` deploys by a plain transaction: a factory call made as the
  EntryPoint's SenderCreator, or a 7702 delegation from devnet's relayer.
- **Bundler**: `aa.bundler` (`url`, `transport`, `flush`, `client({ account, sponsor,
  bundleOnReceipt })`); `bundler: Bundler.dev({ bundling: "manual" })` picks its mode and `"none"`
  starts none. `bundleOnReceipt` flushes before the first receipt request, so code that sends and
  waits works in `manual` mode too.
- **Paymaster**: Pimlico's singleton paymasters (V8 also serves v0.9) with 1,000 ether deposited,
  behind `pm_getPaymasterStubData`, `pm_getPaymasterData`, `pm_sponsorUserOperation`,
  `pm_validateSponsorshipPolicies` and `pimlico_getTokenQuotes`. `sponsor: true` pays from the
  first policy, `{ policy }` from a named one, `{ token }` in an ERC-20 token at its configured
  `exchangeRate`. Policies (`sponsor`, `senders`, `maxOps`) and `setPolicy` revert with the devnet,
  so `maxOps` counts per test; a declined operation is JSON-RPC error -32000 naming the policy. A
  deposit below its threshold is raised in storage before signing (no block), as `upkeep()` does.
- **Workers** start their own bundler and paymaster from the manifest, without running setup.

## Dev bundler

An in-process ERC-4337 bundler for EntryPoint v0.6, v0.7, v0.8 and v0.9, made for tests: it shares
the devnet's snapshots, reads chain time instead of the wall clock, and sends bundles synchronously,
so `eth_sendUserOperation` returns once the op is on chain.

```ts
import { createDevBundler } from "devnet/bundler"
import { createBundlerClient } from "viem/account-abstraction"

await using bundler = await createDevBundler({ rpc: devnet.l1 }) // or any anvil's URL
const client = createBundlerClient({ client: devnet.l1.client, account, transport: bundler.transport })
const hash = await client.sendUserOperation({ calls: [{ to, value }] })
await client.getUserOperationReceipt({ hash }) // already there in "immediate" mode
```

Effect: `DevBundler.make({ rpc: l1 })` (scoped) or `DevBundler.layer`; `DevBundler.routes(bundler,
{ path })` mounts it on another `HttpRouter`.

- **Transports**: `transport` answers in process; `url` serves JSON-RPC (batches too, `GET
  /health`) on `127.0.0.1` and a free port, or `http: { port, host }`; `http: false` serves none.
- **Methods**: ERC-7769's `eth_sendUserOperation`, `eth_estimateUserOperationGas`,
  `eth_getUserOperationReceipt`, `eth_getUserOperationByHash`, `eth_supportedEntryPoints` and
  `eth_chainId`; `debug_bundler_sendBundleNow` (one bundle), `setBundlingMode`, `dumpMempool`,
  `clearState`, `clearMempool`, `dumpReputation`, `setReputation`, `clearReputation`,
  `getStakeStatus`, `setConfiguration` and `sendUserOperationSkipValidation`;
  `devnet_validateUserOperation`; `pimlico_getUserOperationGasPrice`,
  `pimlico_getUserOperationStatus` and `pimlico_sendUserOperationNow`. Errors carry ERC-7769's codes and the EntryPoint's `AAxx`
  reason, so viem's typed errors (`UserOperationSignatureError`, …) work; from `request` they are
  `UserOperationFailed` reasons.
- **Bundling**: `immediate` (the default; one op per bundle, sent before the call returns), `auto`
  (bundles in the background) or `manual` (queued until `flush()` or `sendBundleNow`; use it to
  test pending ops and bundle composition). `immediate` needs a chain that mines on its own.
- **Validation**: `entrypoint` (the default) simulates with the EntryPoint's own checks (signature,
  prefund, nonce, validity window on chain time) and runs `handleOps` as an `eth_call` first;
  `full` adds ERC-7562's rules, reputation and mempool rules on a traced validation (see [Full validation](#full-validation-erc-7562)); `off` sends what it gets.
- **Estimation**: limits are measured with the EntryPoint's simulation plus a 10 % margin
  (`gas.margin`), and a binary search finds the gas a call that checks `gasleft()` needs.
  `preVerificationGas` counts calldata (with EIP-7623's floor from Prague on) and, on OP Stack
  chains, the L1 data fee from the `GasPriceOracle`. A state override is honoured.
- **Mempool**: 2D nonces (one op per sender and key per bundle, queued sequences in order), a
  replacement must raise both fees by 10 %, at most 4 queued ops per sender, ops expire on chain
  time and wait for their `validAfter`.
- **EIP-7702**: an op carrying an authorization delegates the EOA in its bundle (v0.8 and v0.9);
  the authorization is checked first: one signed by another key or for another chain is refused
  (`-32602`), one at a stale nonce fails the op, not the bundle.
- **Executors**: keys derived per EntryPoint version (`executors`, 1 by default), funded without a
  transaction and topped up before each bundle.
- **Isolation**: under the `aa` module its participant is registered for you, and its mempool
  reverts with the chains, so nothing is resubmitted and no receipt outlives its op (by hand:
  register `bundler.participant` with `Isolation.registry`). A standalone bundler belongs to no
  devnet: call `clear()` after reverting the chain yourself.
- **Speed**: about 6 ms per op (estimate, send and receipt, p50; 8 ms p95) on a chain that mines
  at once. devnet's default mining mode coalesces transactions for 20 ms before mining a block,
  which each bundle waits for; give a chain `anvil: { mining: { mode: "auto" } }` where that matters.

### Full validation (ERC-7562)

`validation: "full"` traces each operation's validation (a JS tracer anvil runs, a few KB per
trace; `compliance.collector: "struct"` uses the struct logger instead) and applies ERC-7562 as a
public bundler would, so an account, paymaster or module that passes here behaves on a real mempool.

```ts
const bundler = yield * DevBundler.make({ rpc: l1, validation: "full" })
const report = yield * DevBundler.validate(bundler, userOperation, { entryPoint: entryPoint07Address })
// report.violations: [{ rule: "STO-031", entity: "paymaster", code: -32502, message: "…" }]
```

`validate` (also `bundler.validate` on `createDevBundler`'s handle and on
`devnet.<chain>.aa.bundler`) runs full validation without admitting the op, whatever the mode;
`userOpCompliant(bundler, op, { entryPoint })` from `devnet/assert` throws a `DevnetAssertionError`
listing every violation. In `full` mode `eth_sendUserOperation` answers the first violation with
`-32502` and a message naming the entity and the rule (`paymaster uses banned opcode: TIMESTAMP
(OP-011)`).

| Rules                                                                  | What is checked                                                                                                                                                 |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OP-011, 012, 013, 020, 031, 032, 041, 042, 051–055, 061, 062, 070, 080 | Opcodes, creations, code-less targets, EntryPoint access, value calls, precompiles (those `eth_config` lists among 0x01–0x11 and P256VERIFY), transient storage |
| STO-010, 021, 022, 031–033                                             | Storage by entity and stake, with associated slots from the traced `KECCAK256` inputs                                                                           |
| STO-040, AUTH-040, EREP-010, LIM-070                                   | At admission: an entity that is another op's sender, one delegate per sender, the paymaster's deposit, `preVerificationGas`                                     |
| STO-041, GREP-020, GREP-010                                            | At bundling: associated storage in another bundled op's sender waits; throttled and banned entities' ops                                                        |
| COD-010, EREP-055, EREP-015/020/030, GREP-040                          | The second validation at bundle time: changed code, a context of another size, and who is penalised                                                             |
| GREP-010/020, UREP-010/020, GREP-050                                   | Reputation                                                                                                                                                      |
| EREP-040, EREP-050, AUTH-030                                           | Aggregators must be staked, unstaked paymasters return no context, 7702 accounts only as their own sender                                                       |

Not implemented: EREP-070, LIM-010/020/030/040/050/060; the P2P and alt-mempool rules do not apply
to a local bundler.

- **Reputation** runs on chain time: `opsSeen` and `opsIncluded` decay by 23/24 per hour of chain
  time, so `ChainClock.advance` decays it, and it reverts with the chains. A sender counts only
  when staked. `bundler.reputation.dump(entryPoint)` / `set` / `clear` read and set it;
  `compliance.reputation: false` turns it off, `compliance.limits` changes ERC-7562's constants.
- **Staking**: an entity is staked with at least `compliance.minStake` (1 ether) for at least
  `compliance.minUnstakeDelay` seconds (86,400). `DevBundler.specTestProfile` is what
  eth-infinitism's bundler-spec-tests expects (`manual` bundling, a 2-second delay).
- **Aggregators**: an account that names an aggregator carries the signature its
  `validateUserOpSignature` returns, bundles group ops by aggregator into `handleAggregatedOps`,
  and full mode traces the aggregator as an entity. On v0.7+ the aggregated account must be
  deployed (Alto's simulation contracts refuse aggregated ops; devnet rebuilds the result).
- **Cost**: one `debug_traceCall` replaces the simulation's `eth_call`; tracing takes 6–9 ms per
  validation on anvil 1.10.1, gated in tests by request count, trace size and traced steps.
- **Conformance**: all 473 of eth-infinitism's bundler-spec-tests that run (pinned at `17bd608d`,
  EntryPoint v0.8) pass on anvil, in CI. Against Alto 0.0.21 in safe mode the corpus of 224 rule
  cases agrees but for eight documented differences, all on Alto's side or its error code
  (`test/conformance/divergences.ts`).

### Alto and Rundler

`aa({ bundler })` takes a real bundler instead of the dev bundler, when a test should see what a
production bundler accepts (ERC-7562 rules, reputation, its own estimation):

```ts
import { aa, alto, rundler } from "devnet/modules/aa"

aa({ chains: ["l1"], bundler: alto() }) // pnpm add -D @pimlico/alto@0.0.21
aa({ chains: ["l1"], bundler: rundler() }) // downloaded on first use
```

|                  | dev                 | `alto()`                        | `rundler()`                                      |
| ---------------- | ------------------- | ------------------------------- | ------------------------------------------------ |
| What runs        | in process          | `@pimlico/alto` 0.0.21 (yours)  | Rundler 0.11.0 (sha256-pinned download)          |
| Startup          | instant             | about 1 s                       | about 0.3 s, after mining the chain to block 100 |
| ERC-7562         | not checked         | safe mode (default)             | safe mode (default)                              |
| Validity windows | chain time          | chain time (patched)            | wall clock                                       |
| After a revert   | its mempool reverts | full reset (default) or restart | restart (default) or clear                       |

- **One process per EntryPoint**, behind one URL: Alto validates factories correctly only when it
  serves one EntryPoint, and Rundler bundles on demand only with one builder. `bundling` is
  manual: `flush()` (or `sendUserOperation`) bundles and waits for the receipts.
- **Alto is patched in memory.** devnet starts it with `node --import <devnet's hooks> alto.js`,
  which changes a few of its files as they load; nothing in `node_modules` is written. The patches:
  - `safe-mode-anvil`: the safe-mode fixes for anvil's JS tracer (from the Namera and bluechip
    projects);
  - `chain-time`: validation reads the latest block's time (`timeSource: "wall"` turns it off);
  - `full-reset`: `debug_bundler_clearState` also frees tracked bundles and executors and forgets
    receipts;
  - `bind-localhost`: the RPC server binds `127.0.0.1`, on a free port it reports.

  Every patched file is checked against a pinned sha256 before Alto starts; another version or an
  edited file fails with `PatchFailed`. The patch data is GPL-3.0-or-later (it comes from Alto),
  shipped as data in `src/internal/alto/patches.ts`; see `THIRD_PARTY_NOTICES.md`.
- **Keys** are derived per chain and EntryPoint and funded without a transaction. Alto reads them
  from a config file only you can read, Rundler from its environment; neither is on a command
  line. RPC and metrics bind `127.0.0.1`.
- **Staking**: `aa` stakes its paymasters and Kernel's factory with 1 ether for a day, as safe-mode
  bundlers require (Rundler refuses less than 1 ether).
- **Reverts**: a bundler a test used is reset or restarted before its next use after the devnet
  reverts (the chain has reverted by then), so the same operation lands again and no receipt
  outlives its operation. A bundler nobody used is left alone.
- **Conformance**: `pnpm test:bundlers` runs the same scenarios on the three backends. Where they
  differ:
  - Alto 0.0.21 validates EntryPoint 0.6 operations without safe mode (its v0.6 simulation does not
    run on anvil), with a warning;
  - Alto refuses a second sponsored account creation while another is queued (it validates it
    with the paymaster's pending operations); one at a time, as `sendUserOperation` sends, works;
  - Rundler refuses Simple7702 operations (viem's `0x7702` factory marker) and Kernel 3.3
    (it counts the factory staker's `CREATE2` against the account);
  - Rundler checks validity windows against the wall clock, so a window on devnet's chain time
    can be refused.
- Tempo and Monad chains are not supported by either in this release.

## Isolation

A devnet takes a **baseline** snapshot once it is ready (after its modules and `Isolation.OnReady`
hooks). Tests rewind to it instead of restarting anything:

```ts
await devnet.reset() // back to the baseline (a few ms per chain)

{
  await using isolation = await devnet.isolate() // a snapshot that reverts when the block ends
  await devnet.op.setBalance({ address, value: 1n })
}

const snapshot = await devnet.snapshot() // or by hand: snapshot / revert
await devnet.revert(snapshot)
```

- A snapshot covers every chain and every isolation participant (bundlers, relayers, module
  state): chains are snapshotted first and reverted last. Reverting to a snapshot keeps it usable
  and drops the later ones; reverting to a dropped one fails with `SnapshotNotFound`.
- anvil does not restore the mining mode or the block timestamp interval on revert; devnet does,
  and checks that the head is the snapshot's. Impersonations left behind are stopped.
- A revert first waits, up to `Snapshot.QuiesceTimeout` (2 s), for the devnet's requests in
  flight: a write a test left unawaited fails the revert with `IsolationFailed` naming it, instead
  of landing on the next test's state.
- `reset` never uses `anvil_reset`, which wipes a loaded state. A chain broken behind devnet's
  back (someone called `anvil_reset`) is reloaded in place from the baseline instead, and
  `Snapshot.stats` counts it. A restart or crash drops every snapshot and takes a new baseline.
- In the per-test cycle one snapshot per chain is outstanding, so anvil's memory stays flat
  (measured: 24 MB before and after 1,000 cycles).
- `Devnet.layerIsolated` / per-file isolation starts fresh anvils from the baseline, written as
  state files the first time a manifest is described.

Effect: `Snapshot.take`, `revert`, `reset`, `scoped`, `isolated` (`effect.pipe(Snapshot.isolated(Local))`)
and `layerIsolated`; `chain.snapshot` and `chain.revert` for one chain.

## State files

`StateFile.dump(chain)` saves a chain's accounts (code, storage, balance, nonce) and head, without
its block and transaction history, in canonical form: the same state always gives the same bytes.
`StateFile.write` writes `<name>.state.json.gz` and `<name>.state.manifest.json` atomically (the
manifest names the anvil, chain, hardfork, head and hash). `StateFile.read` checks the hash,
`validate` checks the target chain and anvil version (an older anvil than the writer's is refused),
and a chain starts from one with `Source.state(file.path)` or loads it with `StateFile.load`. A
chain started from a state file keeps the head's number and timestamp; the next block follows at
the interval. `kind: "full"` keeps the history.

## Time

Chain time moves only with blocks. Every chain starts at a pinned timestamp and advances a fixed
interval per block, so block `n` is at the start plus `n` intervals, whatever the wall clock says.

```ts
await devnet.clock.advance("1 day") // one block on every chain, at one shared timestamp
await devnet.clock.warp(new Date("2027-01-01T00:00:00Z"))
await devnet.clock.now({ chain: "op" })
await devnet.op.simulateAt({ advance: 3600n, calls: [{ to, abi, functionName: "claim" }] })
```

- `advance` takes whole seconds; going back fails with `ClockBackwards`; `mine: false` only sets
  the next block's timestamp.
- `simulateAt` runs calls as if in the next block at a chosen time (`eth_simulateV1`), without
  mining or changing anything: check what happens after a deadline without moving every chain.
- Effect: `ChainClock.now`, `advance`, `warp`, `simulateAt`, and `ChainClock.layerFollowChain(Local)`,
  an Effect `Clock` that reads chain time (`DateTime.now` in the code under test agrees with
  `block.timestamp`; sleeps stay real; use `it.live`).

## Accounts and funding

```ts
const alice = await devnet.accounts.derive("transfers: alice") // 100 ether on every chain
await devnet.op.fund({ address: alice.address, ether: 10n ** 18n, tokens: { [usdc]: 1_000_000n } })
await devnet.op.setAllowance({ token: usdc, owner: alice.address, spender: router, amount: 1n })
await using whale = await devnet.op.impersonate({ address: holder, lendEther: 10n ** 18n })
```

- `derive(label, { index, fund })` gives each label its own key, the same in every run, so tests
  never share nonces or balances.
- Funding sets balances directly: no transaction, no block (`mine: true` mines one, for services
  that read by block number). Token balances are found by devnet's own slot discovery, trying each
  slot `balanceOf` reads with an `eth_call` override so nothing is written; it handles Vyper's
  mapping order, proxies and packed balances (keeping the other bits). anvil's `anvil_dealERC20`
  and a token's own `mint` are the fallbacks. `totalSupply` is not changed by a slot write.
- `impersonate` with `lendEther` tops the balance up and sets it back exactly afterwards.
  Concurrent sends from one impersonated address must be sequenced by the caller.
- On a Tempo chain, `derive` also funds the chain's fee token: the ether amount at the token's 6
  decimals by default (`fund: { feeToken }` to choose).

## Tempo

A Tempo chain (`tempo()`, `Chain.tempo()`) runs anvil's Tempo network on `T14`. Its client is viem's
Tempo client: transactions are Tempo transactions (`0x76`) paid in a fee token, PathUSD unless
`tempo({ feeToken })` names another, and `client.token`, `client.fee`, `client.accessKey` and the other
viem Tempo actions work against it. Expiring nonces are dated on chain time, so they keep working after
`clock.advance`.

```ts
const devnet = await createDevnet(
  defineDevnet({ chains: { pay: tempo({ anvil: { tempo: { feePayer: { account: 3 } } } }) } })
)

await devnet.pay.tempo.fundFeeToken({ to: alice.address, amount: 1_000_000n }) // no transaction
await devnet.pay.tempo.setFeeToken({ account: alice.address, token: alphaUsd })
{
  await using _sponsor = await devnet.pay.tempo.withFeePayer(sponsor) // the client signs for the sponsor
  await send(devnet.pay.client, { account: brokeAccount, to, value: 0n })
}
await devnet.pay.client.token.transferSync({ token, to, amount: 1n, feePayer: true }) // anvil co-signs
```

- `feePayer: true` has anvil co-sign as its fee payer: `anvil.tempo.feePayer` (a dev account index or
  address; the last dev account by default). Validation refuses a fee payer anvil holds no key for.
- `withFeePayer(account)` sponsors every transaction of the chain's client until it is disposed, and
  restores the previous sponsor; reverting the devnet restores the sponsor of the snapshot's time.
- `fundFeeToken`, `setFeeTokenBalance`, `setFeeToken`, `setValidatorFeeToken`, `setFeeAmmLiquidity`
  and `createToken` change state without a transaction; `consensusIdentity` and
  `rotateConsensusIdentity` read and schedule the development consensus key. Each Tempo chain gets
  its own consensus seed from its name.
- `getFinalization({ height? })` returns a block's finalization certificate (mine a block first), and
  `classifyTransaction({ serializedTransaction })` the payment or general lane of a raw transaction.
- In Effect, the same verbs are the `Tempo` module (`Tempo.fundFeeToken(pay, …)`, scoped
  `Tempo.withFeePayer(pay, sponsor)`) and `pay.tempo` on the chain's handle. On a chain of another
  family they are a type error, and fail with `Unsupported`.
- `devnet/viem` has them as `client.devnet.tempo.*` and the standalone `tempo` namespace.
- Slim state files keep Tempo state: fee-token balances, users' fee tokens and access keys.

## Declaring a devnet (Effect)

A devnet is declared once, as data: chains in a record, by name, and the modules it enables. The
record form and the builder give the same value:

```ts
import { Backend, Chain, Devnet } from "devnet/effect"
import { Effect, Layer } from "effect"

class Local extends Devnet.make("local")
  .add({ l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }), t: Chain.tempo() })
{}

// The same declaration: Devnet.define({ id: "local", chains: { l1: …, op: …, t: … } })

const LocalLive = Devnet.layer(Local).pipe(Layer.provide(Backend.layerProcess))

const program = Effect.gen(function*() {
  const op = yield* Devnet.chain(Local, "op")
  yield* op.setBalance({ address: "0x…", value: 10n ** 18n })
  return yield* op.use((client) => client.getBlockNumber())
})
```

- **Names.** Chain names are identifiers and become members of the devnet handle (`devnet.op`), so
  names the handle already uses (`accounts`, `snapshot`, `then`, …, see `Devnet.reservedNames`) are
  rejected, as type errors and, for declarations built at run time, as a `DeclarationError` with the
  same text. An `opStack` or `base` chain's `parent` must be a declared Ethereum chain.
- **Chain ids.** A chain without `chainId` gets its family's default (31337), or the next free id, so
  fresh chains never share one. Forks keep the upstream's id.
- **Startup.** Chains start after their parents and modules after their chains; everything else
  starts at once (`Devnet.Concurrency` bounds it). The first failure stops the rest, and every process
  stops with the layer: modules first, then children before parents.
- **Chain handles.** `Devnet.chain(Local, "op")` is a running chain: its viem client (signing with the
  first dev account), `use` to run viem calls as an effect (interrupting it aborts the requests; viem
  errors become `DevnetError` reasons), the verbs `mine`, `setBalance`, `impersonate`, `dealErc20` and
  `send` (which decodes a revert down to the call that failed), `logs`, `status` and `restart` (same
  port, same client). `Devnet.RpcTracing` puts each JSON-RPC request in a span.
- **Bind once.** Each layer value is one devnet. Bind `Devnet.layer(Local)` to a constant and reuse
  it; `Layer.fresh(LocalLive)` makes a second, separate one.
- **Workers.** `Devnet.describe(Local)` returns a JSON-safe `Manifest` (no fork URLs). Another
  process uses the same devnet with `Devnet.layerAttach(Local, manifest)`, which starts nothing and
  checks that each node is still the one described, or gets a private copy with
  `Devnet.layerIsolated(Local, manifest)`. A manifest from a different declaration is refused.

### Process modules

A process module runs next to the chains (a bundler, a relayer, an indexer) and adds typed fields to
its chains' handles:

```ts
import { Module, Sidecar } from "devnet/effect"
import { Effect } from "effect"

interface Indexer extends Module.Contribution {
  readonly effect: { readonly indexer: { readonly url: string } }
  readonly promise: { readonly indexer: { readonly url: string } }
}

export const indexer = Module.define<Indexer>()({
  name: "indexer",
  start: (context, options: { readonly image: string }) =>
    Effect.gen(function*() {
      const sidecar = yield* Sidecar.Sidecar
      const handle = yield* sidecar.run() /* … the indexer's spec, pointed at context.chain("app").rpcUrl … */
      return {
        chain: () => ({ indexer: { url: handle.endpoints["http"]! } }),
        manifest: () => ({ url: handle.endpoints["http"]! })
      }
    }),
  attach: (_context, _options, entries) =>
    Effect.succeed({ chain: (chain) => ({ indexer: { url: String(entries[chain]?.["url"]) } }) })
})
```

`start` runs in a scope that lives as long as the devnet. Its instance can also register isolation
participants (state snapshotted with the chains), merge logs into the devnet's, and add services.
Setup modules, which deploy contracts and cache the result, arrive with a later release;
`Devnet.layer` refuses them until then.

## Processes and cleanup

Every process devnet starts (anvil, bundlers, helper servers) runs in its own process group and is
owned by an Effect scope. When the scope closes, because a test finished, failed, timed out or was
interrupted, devnet sends the group `SIGTERM` and `SIGKILL` after `ForceKillAfter` (5 seconds by
default), so a half-started chain is never left running.

- **Ctrl-C.** Run Effect programs with `NodeRuntime.runMain` from `@effect/platform-node`: `SIGINT`
  and `SIGTERM` interrupt the program, its scopes close and every devnet process stops before it
  exits.
- **Hard kills.** If the owning program dies without running finalizers (`SIGKILL`, `process.exit`),
  its processes keep running. Each one has a pid file in `DEVNET_STATE_DIR` (default
  `<tmpdir>/devnet-<uid>`), and `Backend.sweep()` stops the processes whose owner is gone. The
  process backend sweeps automatically when it starts.
- **Crashes.** A process that dies on its own is reported as a `ProcessCrashed` error with its exit
  code or signal and its last 50 output lines; stopping a devnet is never reported as a crash.
- **Load.** `ResourceBudget.layer(ResourceBudget.fromCores())` limits how many processes run and start
  at once, so a test run on a small CI runner queues its chains instead of timing out.
- **Prewarm.** `Backend.prewarm(spec, { size })` starts chains ahead of time and hands them out ready.

Windows support is best effort: processes are stopped with `taskkill /T`, and `sweep` only reports.

## Cross-chain messaging

The `relayer` module (`devnet/modules/relayer`) moves messages between the chains of one devnet. The
protocols' own contracts and viem's OP Stack actions then work unchanged on local anvils. Everything
here is `@stability experimental`.

```ts
import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"
import { opDeposits, opWithdrawals, relayer, superchain, superchainInterop } from "devnet/modules/relayer"

const op = superchain({ l2: [901, 902] }) // bundled OP genesis: L1 900, L2s 901–905
await using devnet = await createDevnet(defineDevnet({
  chains: {
    l1: ethereum(op.l1),
    op: opStack({ parent: "l1", ...op.l2[901] }),
    op2: opStack({ parent: "l1", ...op.l2[902] })
  },
  modules: [
    relayer({
      routes: [
        opDeposits({ from: "l1", to: "op" }),
        opWithdrawals({ from: "op", to: "l1" }),
        superchainInterop({ chains: ["op", "op2"] })
      ]
    })
  ]
}))

await devnet.l1.client.depositTransaction({/* … targetChain: devnet.op.chain */})
await devnet.relayer.flush() // the L2 transaction hash is the one getL2TransactionHashes predicts
```

- **Topology.** `superchain({ l2 })` gives an L1 (chain 900) with the real OP Stack L1 contracts and
  up to five L2s (901–905) with the predeploys, interop included.
  - The genesis data is generated by op-deployer (contracts-bedrock, MIT) with
    `node scripts/bin.ts op-genesis`, and ships with devnet.
  - Each L2 gets `l1Contracts`, so viem's L1/L2 actions find the portal, the bridges and the dispute
    game factory.
- **Routes.**

  | Route                        | What it relays                                                       | Fidelity and limits                                                                                                                        |
  | ---------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
  | `opDeposits`                 | `TransactionDeposited` → the unsigned `0x7E` deposit                 | L2 hash equals viem's prediction; contract senders aliased; reverting deposits still mint                                                  |
  | `opWithdrawals` (`"replay"`) | `MessagePassed` → finalized on the L1 by the portal, impersonated    | Bridges and messengers complete; no proof                                                                                                  |
  | `opWithdrawals` (`"proven"`) | `MessagePassed` → a devnet proposal (`DevnetDisputeGame`, type 4242) | viem's `proveWithdrawal`, `getWithdrawalStatus`, `finalizeWithdrawal` unchanged; the portal's 7-day delay applies (`devnet.clock.advance`) |
  | `superchainInterop`          | `SentMessage` → `relayMessage` with the checksum access list         | Identifiers validated; `validate: "strict"` also refuses forged ones sent by hand; dependency parking                                      |
  | `arbitrumMessaging`          | `DevnetArbBridge` deposits and retryables ↔ `ArbSys.sendTxToL1`      | With `Container.nitroDevnode()`; retryables run from the relayer's key; no snapshots                                                       |
  | `route(...)`                 | Any event, with your own decode and delivery plan                    | Plans: raw transaction, signed call, impersonated call with storage writes around it, admin method, sequence                               |

- **Modes.**
  - `manual` (the default): nothing moves until `flush`.
  - `auto`: relays on each new source block.
  - `delayed: { blocks, seconds }`: holds messages until enough blocks or chain time have passed;
    `devnet.clock.advance` moves them.
- **Flush.** `flush` repeats until nothing new appears, so a deposit whose L2 call starts another
  message is relayed in one call.
  - A route that never settles fails with `RelayFailed` (`loop`).
  - `deliver`, `drop`, `pending`, `messages`, `waitFor` and `events()` give finer control.
- **Isolation.** The relayer takes part in devnet snapshots: a revert puts its messages and cursors
  back with the chains.
- **Failures.** `RelayFailed` names the route, the message and the phase. A reverted delivery carries
  the decoded revert. `InvalidMessage` reports a failed interop check.

## Docker

devnet can run chains, sidecars and services in Docker containers. Everything below is
`@stability experimental`.

**Requirements.** A Docker Engine on a unix socket: Docker Engine on Linux, Docker Desktop, OrbStack,
Colima, Rancher Desktop or Podman (API 1.41 or newer). devnet looks for the socket in this order:

1. the `socket` option;
2. `DOCKER_HOST`;
3. the current docker context;
4. `/var/run/docker.sock`;
5. the sockets of the runtimes above.

`tcp://` and `ssh://` hosts are refused. Compose projects also need the `docker` CLI with its
compose plugin.

```ts
import { postgres, startContainer } from "devnet/docker"
import { Container } from "devnet/effect"

// Effect: a container for the length of a scope
const web = Container.make({
  name: "web",
  image: "busybox:1.37.0",
  command: ["httpd", "-f", "-p", "8080"],
  ports: { http: 8080 },
  readiness: Container.http("http", { status: 404 })
})
// yield* Container.run(web) → handle.ports.http.url, handle.logs, handle.exited

// Promise: the same with `await using`
const db = postgres()
await using running = await startContainer(db)
```

- **Containers.** `Container.make` declares an image, named ports (each published on a free port of
  `127.0.0.1`), files to copy in, a health check and readiness.
  - Readiness is one of `http`, `rpc`, `log`, `healthy` or `completed` (for one-shot jobs), or
    several with `all`.
  - `Container.run` waits for readiness while racing the container's exit and `startupTimeout`.
    An early exit fails with `ContainerFailed` (phase `exited`), with the exit code and the last
    output lines.
- **Chains in containers.** `ethereum({ backend: Container.anvil() })` runs anvil from Foundry's
  image behind the same chain handle; provide `Container.layerBackend` on top of
  `Backend.layerProcess`. `createDevnet` provides it when a declaration needs it.
- **The real Tempo node and Nitro.**
  - `tempo({ backend: Container.tempoNode() })` runs the real Tempo node (chain id 1337, hardfork
    T15).
  - `custom({ backend: Container.nitroDevnode() })` runs Arbitrum Nitro in dev mode (chain id
    412346), prepared as `nitro-devnode` does.
  - Both are for checks against the real node. They have no anvil cheats, snapshots or clock
    control: those calls fail with `Unsupported` naming the engine, so isolate their tests per file.
  - On the Tempo node, `fundFeeToken` funds through its faucet.
- **Rundler from its image.** `rundler({ runtime: "docker" })` runs the pinned Rundler image through
  `Container.layerSidecar`.
- **Stacks.** `Stack.make(id, { services, dependsOn, env })` runs services on a network of their own,
  reaching each other by key (`http://db:5432`).
  - Services start in dependency order (`started`, `healthy`, `completed`) and stop in reverse.
  - `Stack.module(stack)({ chains })` enables a stack in a devnet. `env` gets the chains' URLs as
    containers reach them, and workers attach from the manifest without Docker.
  - A `Container.postgres()` in an enabled stack is restored with the chains through template
    databases. Outside a stack, use `Container.isolatePostgres`.
  - `Container.otterscan({ rpcUrl })` serves the Otterscan explorer.
- **Compose.** `Compose.make(id, { files, ports })` runs a compose file through `docker compose`.
  - The project gets a unique name, devnet's labels and `up --wait`.
  - Teardown runs `down -v`.
  - `network_mode: host` is refused unless `allowHostNetwork` is set.
- **Host access.** Containers devnet starts map `host.docker.internal` to the host.
  `Docker.fromContainers(url)` rewrites a host URL (such as a chain's `rpcUrl`) for containers. On a
  Linux engine it relays a port of the bridge gateway to the loopback, because a server bound to
  `127.0.0.1` is unreachable from containers there.
- **Cleanup.**
  - Every container, network and volume carries `devnet.*` labels (session, owner pid, host, time
    to live).
  - `Docker.layer` sweeps the leftovers of dead sessions when it starts, and `Docker.sweep()` (or
    `sweep()` from `devnet/docker`) does it on demand.
  - devnet never uses host networking for its own containers.
- **Images.** Every image is pinned by tag and digest; `Docker.pinnedImages` lists them for
  pre-pulling in CI. Private registries use the docker config's `auths` and credential helpers.

### Docker troubleshooting

- _No Docker socket found_: start the runtime, or point `DOCKER_HOST` (or `docker context use`) at
  its socket.
- _The Engine speaks API 1.40_: devnet needs 1.41 or newer; upgrade the runtime (old Podman).
- _A published port refuses connections for a moment_: Colima and Docker Desktop forward ports
  shortly after a start; readiness checks wait for it, your own first request might not.
- _A pull from ghcr.io fails with 401 or 403_: `docker login ghcr.io`, or pass `auth`.
- _A container cannot reach a chain on Linux_: use `Docker.fromContainers(chain.rpcUrl)` rather
  than `host.docker.internal` with the chain's own port.
- _`Unsupported … tempo-node` or `… nitro`_: the real nodes have no anvil cheats or snapshots; use
  the anvil-backed family for those tests.

## Contracts and debugging

### Artifacts and deploys

```ts
import { loadFoundryArtifact } from "devnet/artifacts"
import { deployArtifact, deterministicDeploy, etchArtifact } from "devnet/viem"

const vault = await loadFoundryArtifact({ out: "out", contract: "Vault.sol:Vault" }, { abi: vaultAbi })
const { contract } = await deployArtifact(client, { artifact: vault, args: [usdc], libraries: { MathLib: lib } })
await devnet.l1.deploy({ artifact: vault, args: [usdc], salt }) // CREATE2, same address everywhere
```

- `loadFoundryArtifact` / `loadHardhatArtifact` (`devnet/artifacts`, or `Artifact.loadFoundry` /
  `loadHardhat` as effects) read Foundry and Hardhat 3 artifacts with their link and immutable
  references. A pinned `abi` types the artifact and is checked against the file: a drift lists what
  was added and removed. When forge wrote one file per compiler, pass `solc`.
- `deployArtifact` links libraries (`"File.sol:Lib"`, or a bare name when unique), types constructor
  arguments (required exactly when the constructor takes them) and returns a viem contract instance.
  With `salt` it deploys through the deterministic deployer (`deterministicDeploy`, idempotent:
  code already there is kept); `predictAddress` gives either address. `etchArtifact` writes runtime
  code without a constructor and refuses immutables unless `immutables: "zero"`.
- Chains have `deploy` and `label` (both APIs).

### Labels and decoding

Every deploy, module contract and `label(client, { address, label, abi })` lands in the chain's ABI
registry, so reverts, logs and traces name contracts without passing ABIs around.
`decodeRevert(error, { client })` walks an error's cause chain to its revert data and decodes it, in
order: `Error(string)`, `Panic` (with what the code means), the reverting contract's ABI, every
registered error, ABIs you pass, well-known OpenZeppelin v5 / Solady / EntryPoint errors, then, only
when you pass `lookup: signatureLookup()`, Sourcify's signature database (cached in memory, or in
a file with `fileSignatureCache()` from `devnet/artifacts`). `decodeLogs` labels and decodes logs.

### Traces

`traceTransaction` and `traceCall` return the call tree decoded: labels, functions with their
arguments and results, reverts, events. `formatTrace` prints it like `cast run`:

```
[31245] Vault::deposit(100)
├─ [2603] USDC::transferFrom(0xf39F…, 0x5FbD…, 100)
│  └─ ← [Revert] ERC20InsufficientAllowance(0x5FbD…, 0, 100)
└─ ← [Revert] ERC20InsufficientAllowance(0x5FbD…, 0, 100)
```

Devnet clients trace failing calls on their own (`traceOnFailure`): a reverting `eth_call` or
estimate is traced on the same state, the trace is printed in the error's message and kept on it
(`getTrace(error)`, `deepestRevert(trace)`), and the error is rethrown with its class unchanged.
Effect: `Trace.transaction`, `Trace.call`, `Trace.decodeRevert`, `Trace.format`.

### Assertions

`devnet/assert` loads without Effect and works with any test runner; the client comes first:

```ts
import { anyValue, balancesHaveChanged, emitWithArgs, revertWithCustomErrorWithArgs } from "devnet/assert"

await revertWithCustomErrorWithArgs(client, vault.write.withdraw([100n]), vault, "Insufficient", [0n, anyValue])
await emitWithArgs(client, vault.write.deposit([100n]), vault, "Deposited", { amount: 100n })
await balancesHaveChanged(client, hash, [{ address: alice, amount: -100n }])
```

| Hardhat (hardhat-viem-assertions) | devnet/assert                                                                                  |
| --------------------------------- | ---------------------------------------------------------------------------------------------- |
| `revert`, `revertWith`            | `revert(client, call)`, `revertWith(client, call, reason)`                                     |
| `revertWithCustomError[WithArgs]` | same names; a callee's error decodes too                                                       |
| `emit`, `emitWithArgs`            | same names; arguments by name (any subset) or position, predicates allowed                     |
| `balancesHaveChanged`             | same name; exact per transaction even in a shared block; fee added back unless `includeFee`    |
| —                                 | `erc20BalancesHaveChanged` (the transaction alone in its block), `erc20AllowanceIs`            |
| —                                 | `userOpSucceeded`, `userOpReverted[With\|WithCustomError]`, `userOpSponsored`, `userOpEmitted` |

A call may be a promise or a function returning one; a transaction a hash, a receipt or a `send`
result. A failure throws `DevnetAssertionError` with the deepest failing frame of the trace.
User-operation assertions read the EntryPoint's events from the chain (v0.6–v0.9), and
`userOpEmitted` only sees the operation's own events, not those of others in its bundle. Effect:
`Assert.<same name>(chain, …)`, where a failed assertion is a defect and the call may be an effect.

## Testing with Vitest

`devnet/vitest` runs one devnet per Vitest worker, started before any worker exists, and gives
each test a clean devnet and an account of its own.

```ts
// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({ plugins: [devnet({ config: "./test/devnet.ts" })] })
```

```ts
// test/vault.test.ts
import { devnetTest } from "devnet/vitest"
import Local from "./devnet.ts"

const test = devnetTest(Local)

test("deposits", async ({ app, account }) => {
  await app.send({ account, to: vault, data })
})
```

```
main process (global setup)                  worker (VITEST_POOL_ID = n)
  slot n: anvil, modules, baseline     ◀──    attaches to slot n's nodes (nothing starts)
  control channel (127.0.0.1, token)   ◀──    per test: snapshot → test → revert
```

- **Slots and budget.** The plugin starts `min(slots, maxWorkers)` devnets and lowers `maxWorkers` to
  match, so every worker has one. `slots` defaults to the worker budget:
  `floor((cores − reserve) / (1 + Σ chain cost))`, with 0.5 per local chain and 0.75 per fork, one
  core reserved (11 cores and one chain: 6 slots). `budget: { cores, reserve }` changes the inputs.
- **Isolation.** Every test runs between a snapshot and a revert of the whole slot: chains, bundler
  mempools, paymaster policies, Tempo sponsors and modules. The process that owns the slot does it,
  over a local control channel. `devnet.isolate()`, `snapshot()`, `revert()` and `reset()` (and a
  chain's `snapshot()` and `revert()`) work inside a test the same way. `isolation: "none"` (plugin or
  `devnetTest`) turns it off.
- **Aborted tests.** A test's handle calls end with it: when Vitest aborts the test (a timeout),
  a pending call rejects with the test's abort reason instead of waiting on.
- **One test at a time per slot.** Tests on a slot share its nodes, so `test.concurrent` fails at
  once with `Unsupported` instead of corrupting another test's state. Parallelism comes from slots.
- **Accounts.** `account` is a fresh key per test, repeat and retry, funded without a transaction on
  every chain (`devnetTest(config, { fund: { native, feeToken } })`). Chains are fixtures too
  (`{ app }`); a chain named like a context key (`task`, `expect`, …) is a type error.
- **Files of their own.** `test.isolated()` gives a file a private devnet, started from the slot's
  baseline, for tests that move time far ahead or reorganise blocks.
- **Failure reports.** A failing test gets a `devnet` annotation: the decoded revert, the deepest
  reverting frame of its trace, the slot's log lines and the JSON-RPC calls since the test began,
  with remote URLs reduced to their host. A failure outside the body (a hook) is written to
  `<logsDir>/reports/` and its path printed. `attachments: "always" | "never"` changes when.
- **Watch mode.** A rerun reverts every slot to its baseline; a changed declaration rebuilds the slots.
- **A devnet `devnet up` runs.** `devnet({ config, attach: ".devnet/manifest.json" })` starts no
  slot: the run uses that devnet, from its manifest, with one worker (`maxWorkers` becomes 1). A
  missing manifest, or one from another declaration than `config`, fails the run at once. Tests are
  still isolated, by the worker on the chains only: what the `devnet up` process keeps in memory (a
  dev bundler's mempool, paymaster policies, Tempo sponsors) is not reverted.
- **Without the plugin** each worker starts a devnet of its own. A config that lists its global
  setup files uses `export const setup = setupDevnet(config)` from `devnet/vitest` instead of the
  plugin.

### Testing with @effect/vitest

```ts
import { DevnetTest } from "devnet/vitest/effect"

DevnetTest.layer(Local)("vault", (it) => {
  it.layer(DevnetTest.isolated(Local), { buildPerTest: true })((it) => {
    it.effect("deposits", () =>
      Effect.gen(function*() {
        const app = yield* Devnet.chain(Local, "app")
        const account = yield* DevnetTest.TestAccount
        yield* app.send({ account, to: vault, data })
      }))
  })
})
```

`DevnetTest.layer` attaches to the worker's slot (or starts a devnet in the worker) and sets
`excludeTestServices: true`: under `TestClock`, waits on the nodes would never end. Chain time is the
devnet's own (`ChainClock`). `Snapshot.take`, `revert` and `reset` work on the slot, done by the main
process. `isolated` snapshots and reverts around each test and provides
`TestAccount`; `file` gives a block a devnet of its own; failing `it.effect` tests carry the same
report (`annotateOnFailure` does it by hand).

### Stress-testing your suite

Run the suite with `vitest run --repeats 20 --sequence.shuffle`, two processes at once, to find
tests that depend on order or timing. A flake report should include the failing test's `devnet`
annotation and the slot log. This repository runs its own fixture suite that way (`pnpm stress`).

### Troubleshooting

- _"a worker with VITEST_POOL_ID n … set test.maxWorkers"_: more workers than slots, usually a
  second Vitest project; give it its own plugin or raise `slots`.
- _"the manifest … was produced from a different declaration"_: the worker imported another
  declaration than the plugin's `config`; restart the run.
- A `structuredClone` error at startup: a module's data holds values that cannot cross to workers
  (functions, class instances).
- Several Vitest projects each start their own slots: cores are shared, so lower `slots` per
  project.
- `aa`'s bundler and paymaster run in the main process; workers use them over HTTP. A paymaster
  policy with a `sponsor` function cannot cross processes, so `setPolicy` with one fails with
  `Unsupported` in a worker: use `"always"`/`"never"` with `senders` and `maxOps`.

## Testing dApps with Playwright

`devnet/playwright` starts one devnet per Playwright worker in global setup, isolates every test
with a snapshot, and injects a test wallet into the page, so the dApp's production connector path
(EIP-6963 discovery, `window.ethereum`, wagmi's `injected()`) runs unchanged. Install
`@playwright/test` (1.50 or later); Chromium is the browser tested in CI.

```ts
// playwright.config.ts
import { defineConfig } from "@playwright/test"
import { devnetAppEnv } from "devnet/playwright"
import config from "./devnet.config.ts"

export default defineConfig({
  globalSetup: "./e2e/devnet.setup.ts",
  use: { baseURL: "http://127.0.0.1:5173" },
  // VITE_DEVNET_<CHAIN>_RPC_URL, _WS_URL and _CHAIN_ID, the same for every worker.
  webServer: { command: "pnpm dev", url: "http://127.0.0.1:5173", env: devnetAppEnv(config, { prefix: "VITE" }) }
})
```

```ts
// e2e/devnet.setup.ts
import { devnetGlobalSetup } from "devnet/playwright"
import config from "../devnet.config.ts"

export default devnetGlobalSetup(config)
```

Without options, skip the setup file: `globalSetup: "devnet/playwright/globalSetup"` starts the
declaration exported by the module at `DEVNET_CONFIG` (the export named by `DEVNET_CONFIG_EXPORT`,
`default` otherwise).

```ts
// e2e/swap.spec.ts
import { expect } from "@playwright/test"
import { devnetTest } from "devnet/playwright"
import config from "../devnet.config.ts"

const test = devnetTest(config)

test("swaps", async ({ page, wallet, devnet }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Connect" }).click()
  await expect(page.getByText(wallet.account.address)).toBeVisible()
  await devnet.clock.advance("1 day") // the page's Date.now() and timers follow
})
```

- **Workers and slots.** Global setup starts one devnet per worker (`instances: n` overrides) and
  workers attach by `parallelIndex`. A worker restarted after a failure resets its slot to the
  baseline first. Without the global setup, each worker starts a devnet of its own.
- **Isolation and accounts.** Each test runs between a snapshot and a revert of the whole devnet
  (`isolation: "none"` turns it off). `account` is a fresh funded key per test, repeat and retry,
  and the wallet signs with it.
- **The wallet.** Announced as "Devnet" (`local.devnet.wallet`; `wallet.info` changes it) through
  EIP-6963 and as `window.ethereum`, in every frame. It signs locally (`personal_sign`,
  `eth_signTypedData_v4`) and sends transactions that are mined before the page sees the hash. A
  reverting send fails with code 3 and the decoded reason. It switches between the declared chains
  (an unknown chain is 4902), answers EIP-5792 `wallet_sendCalls` one call at a time, and forwards
  other methods to the current chain. Signing before connecting fails with 4100; `eth_sign` with 4200.
- **Approvals.** `approval: "auto"` (default) answers every request. `"manual"` queues connection,
  signing and sending requests until the test calls
  `wallet.approve(await wallet.waitForRequest({ method }))` or `wallet.reject(request)` (4001). A
  wait fails with the list of pending requests just before the test's timeout. wagmi connects with
  `wallet_requestPermissions`, not `eth_requestAccounts`.
- **From the test.** `wallet.switchChain`, `setAccounts` and `disconnect` emit the provider events
  in every frame. `wallet.requests` logs every request with its outcome.
- **RPC routing.** The `devnetAppEnv` URLs point at `devnet.invalid`, which never resolves. Each
  test's browser context forwards HTTP and WebSocket requests for them to its worker's chains, so
  the app's own reads see the same devnet as the wallet. `rpcRouting: false` turns it off.
- **Clock.** Before the first navigation the browser clock starts at chain time and then runs.
  `devnet.clock.advance` and `warp` fast-forward it (due timers fire); `revert` and `reset` set it
  back. `clock: "none"` leaves the browser clock alone.
- **Failure reports.** A failing test, expected failures included, gets a `devnet` attachment: the
  slot's log lines, the JSON-RPC calls since the test began, the wallet's last revert and its
  request log, with remote URLs reduced to their host.
- **Not covered.** Browser extensions, smart-account wallets, and providers in service or web
  workers. Firefox and WebKit are not tested in CI.

## Command line

The `devnet` binary runs a declaration outside tests. It reads `./devnet.config.ts` by default (Node strips the
types; pass another path as the first argument, and `--export <name>` for a named export).

| Command              | What it does                                                                                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `devnet up`          | Starts the devnet, writes `.devnet/manifest.json` and `.devnet/.env` once it is ready, and runs until Ctrl-C, which removes both. `--env-prefix VITE_DEVNET_` for a Vite app; `--relayer manual` keeps the relayer manual (it is `auto` here). |
| `devnet state build` | Builds every setup module's cached layer. `--check` builds nothing and fails on a missing or stale layer (for CI); `--force` rebuilds everything.                                                                                              |
| `devnet capture`     | Runs the declaration's capture modules against their fork RPCs. `--load-env <file>` loads the RPC URLs first; `--verify-only` checks the cached captures without any RPC.                                                                      |
| `devnet bundler`     | Runs the dev bundler for any anvil (`--rpc <url>`), or Alto or Rundler (`--backend alto`) for a chain of a running `devnet up`.                                                                                                                |
| `devnet doctor`      | Checks Node, anvil 1.10.1, ports, writable directories, peers, Rundler, Docker and Playwright browsers. With `--config`, what the declaration uses must pass.                                                                                  |
| `devnet sweep`       | Stops the processes and removes the Docker resources of devnet runs that were killed. `--dry-run` lists them.                                                                                                                                  |

The `.env` keys are `DEVNET_<CHAIN>_RPC_URL`, `_WS_URL` and `_CHAIN_ID` per chain, `DEVNET_<CHAIN>_<MODULE>_<KEY>`
for each module value (such as the `aa` bundler URL), and `DEVNET_ACCOUNT_<i>_ADDRESS` and `_PRIVATE_KEY` for the
dev accounts. Every command takes `--json`. Errors print their causes, with URLs reduced to their host.

## Errors

Every devnet failure is a `DevnetError` with a tagged `reason`, such as `BinaryNotFound`,
`StartupTimeout`, `ProcessCrashed` or `PortUnavailable`. Messages never contain secrets: fork URLs
are shortened to their host and API keys are redacted. Errors from viem calls are not wrapped.

```ts
import { isDevnetError } from "devnet"

try {
  // start a devnet (coming soon)
} catch (error) {
  if (isDevnetError(error) && error.reason._tag === "BinaryNotFound") {
    console.error(error.message)
    // anvil not found (searched: ~/.foundry/bin/anvil, PATH); install it with: foundryup --install v1.10.1
  }
}
```

With Effect, handle the reasons you care about and let the rest propagate. The reason union is
open: new reasons arrive in minor releases, so keep a default branch instead of matching
exhaustively.

```ts
import { DevnetError } from "devnet/effect"
import * as Effect from "effect/Effect"

declare const start: Effect.Effect<void, DevnetError.DevnetError>

const program = start.pipe(
  Effect.catchReasons("DevnetError", {
    BinaryNotFound: (reason) => Effect.logError(reason.message),
    PortUnavailable: (reason) => Effect.logError(`port ${reason.port} is taken`)
  }, (reason) => Effect.logError(`devnet failed: ${reason.message}`))
)
```

## License

[Apache-2.0](./LICENSE)
