# API reference

Look up a module by its import path. Each page includes the exported types and values, with links to the original declaration for re-exports.

For examples that combine several modules, see the [devnet guides](../README.md).

This reference is generated from TSDoc. Regenerate with `node scripts/bin.ts docs-reference`.

## Promise API

- [`devnet`](devnet.md): Local blockchain environments for viem: the Promise API. Stability: unstable.
- [`devnet/promise/createDevnet`](promise/createDevnet.md): Starting a devnet behind Promises. Stability: unstable.
- [`devnet/promise/handle`](promise/handle.md): Building the Promise handles over the Effect ones. Stability: unstable.
- [`devnet/promise/module`](promise/module.md): Setup modules for the Promise API: `module` for one devnet, `defineModule` for a reusable one. Stability: unstable.
- [`devnet/promise/tempo`](promise/tempo.md): The Tempo verbs of a Tempo chain's Promise handle. Stability: unstable.
- [`devnet/promise/types`](promise/types.md): The types of the Promise handles. Stability: unstable.

## Effect API

- [`devnet/effect`](effect.md): Every `devnet/effect/*` module as a namespace. Stability: unstable.
- [`devnet/effect/Accounts`](effect/Accounts.md): Accounts for tests: a key of its own per test, funded without a transaction. Stability: unstable.
- [`devnet/effect/Alto`](effect/Alto.md): Pimlico's Alto as the `aa` module's bundler (`Bundler.alto(options)`): the user's `@pimlico/alto` 0.0.21, started next to the chain and patched in memory for anvil. Stability: unstable.
- [`devnet/effect/Anvil`](effect/Anvil.md): Starting anvil from a chain's description. Stability: unstable.
- [`devnet/effect/AnvilOptions`](effect/AnvilOptions.md): Typed options for every flag of anvil 1.10.1. Stability: unstable.
- [`devnet/effect/Artifact`](effect/Artifact.md): Loading Foundry and Hardhat artifacts as effects: the loaders of `devnet/artifacts`, failing with a `DevnetError` whose reason is `ArtifactInvalid`. Stability: unstable.
- [`devnet/effect/Assert`](effect/Assert.md): The assertions of `devnet/assert` as effects on a chain: the same names and checks, with the chain instead of a client. Stability: unstable.
- [`devnet/effect/Backend`](effect/Backend.md): Backends run the chain nodes of a devnet. Stability: unstable.
- [`devnet/effect/Binary`](effect/Binary.md): Finding and checking the binaries a devnet runs. Stability: unstable.
- [`devnet/effect/Bundler`](effect/Bundler.md): The bundler behind the `aa` module, as a declaration (`Bundler.dev(options)`) and the contract its backends implement: the in-process dev bundler is built in; Alto and Rundler register their own backends. Stability: unstable.
- [`devnet/effect/Chain`](effect/Chain.md): The chains of a devnet: how to declare one, and the handle of one that runs. Stability: unstable.
- [`devnet/effect/ChainClock`](effect/ChainClock.md): The devnet clock: chain time as a pure function of what tests do. Stability: unstable.
- [`devnet/effect/Compose`](effect/Compose.md): Docker Compose projects, run through the `docker compose` CLI for the length of a scope. Stability: experimental.
- [`devnet/effect/Container`](effect/Container.md): Containers as data, run in a scope. Stability: experimental.
- [`devnet/effect/ContractRef`](effect/ContractRef.md): Contract references: the address, ABI and label of a contract a setup module deployed or adopted. Stability: unstable.
- [`devnet/effect/DevBundler`](effect/DevBundler.md): The dev bundler: an ERC-4337 bundler for tests, in the same process as the devnet. Stability: unstable.
- [`devnet/effect/Devnet`](effect/Devnet.md): A devnet: several chains, declared once, started together. Stability: unstable.
- [`devnet/effect/DevnetError`](effect/DevnetError.md): Errors raised while managing a devnet. Stability: unstable.
- [`devnet/effect/Docker`](effect/Docker.md): The Docker Engine, reached over its unix socket with no dependency beyond `effect` and the HTTP client of `@effect/platform-node`: socket discovery, API version negotiation, and the Engine endpoints devnet's containers, stacks and compose projects use. Stability: experimental.
- [`devnet/effect/Family`](effect/Family.md): Chain families: what kind of chain anvil emulates. Stability: unstable.
- [`devnet/effect/Hardfork`](effect/Hardfork.md): Hardforks per chain family, as anvil names them. Stability: unstable.
- [`devnet/effect/Isolation`](effect/Isolation.md): Isolation: everything a devnet snapshots and reverts together. Stability: unstable.
- [`devnet/effect/Logs`](effect/Logs.md): Line logs of the processes a devnet runs. Stability: unstable.
- [`devnet/effect/Module`](effect/Module.md): Process modules: processes that run next to a devnet's chains, such as a bundler, a relayer or an indexer. Stability: unstable.
- [`devnet/effect/Platform`](effect/Platform.md): The services a devnet needs from the machine it runs on, as layers: Node's processes, files and HTTP, the binary resolver, ports, the process backend and sidecars, and Docker for declarations that run containers. Stability: unstable.
- [`devnet/effect/Ports`](effect/Ports.md): Ports of the processes a devnet runs. Stability: unstable.
- [`devnet/effect/Readiness`](effect/Readiness.md): Checks that decide when a started process is ready. Stability: unstable.
- [`devnet/effect/Redaction`](effect/Redaction.md): Secrets to keep out of logs, errors and test output. Stability: unstable.
- [`devnet/effect/Relayer`](effect/Relayer.md): The relayer of a devnet: the messages its routes observed, their deliveries, and how and when it relays. Stability: experimental.
- [`devnet/effect/ResourceBudget`](effect/ResourceBudget.md): A budget for the processes a devnet runs at once. Stability: unstable.
- [`devnet/effect/Route`](effect/Route.md): Routes: how the relayer moves one kind of message from one chain to another. Stability: experimental.
- [`devnet/effect/Rundler`](effect/Rundler.md): Alchemy's Rundler 0.11 as the `aa` module's bundler (`Bundler.rundler(options)`): the release binary, sha256-pinned and downloaded on first use (or `DEVNET_RUNDLER_BINARY`), one process per EntryPoint behind one URL. Stability: unstable.
- [`devnet/effect/SetupModule`](effect/SetupModule.md): Setup modules: chain state prepared by code, once per chain, cached, and exposed to every process with types. Stability: unstable.
- [`devnet/effect/Sidecar`](effect/Sidecar.md): Sidecars are the helper processes a devnet runs next to its chains: bundlers such as Alto and Rundler, databases, explorers. Stability: unstable.
- [`devnet/effect/Snapshot`](effect/Snapshot.md): Snapshots: the devnet rewound instead of restarted. Stability: unstable.
- [`devnet/effect/Source`](effect/Source.md): Where a chain's state starts from. Stability: unstable.
- [`devnet/effect/Stack`](effect/Stack.md): Several containers as one: services on a network of their own, reaching each other by name, started in dependency order and stopped in reverse. Stability: experimental.
- [`devnet/effect/StateFile`](effect/StateFile.md): State files: a chain's accounts and head, saved to disk and loaded back. Stability: unstable.
- [`devnet/effect/Tempo`](effect/Tempo.md): Tempo chains as effects: fee tokens funded without a transaction, the account that sponsors fees, TIP-20 tokens and the development consensus identity. Stability: unstable.
- [`devnet/effect/Trace`](effect/Trace.md): Traces and revert decoding as effects on a chain: the decoded call trees of `devnet/viem`, and `formatTrace` to print them. Stability: unstable.
- [`devnet/effect/Units`](effect/Units.md): Units for anvil options, as branded numbers. Stability: unstable.

## viem

- [`devnet/viem`](viem.md): devnet's viem layer, without Effect. Stability: unstable.
- [`devnet/viem/actions/balances`](viem/actions/balances.md): Balances: add ether, set ERC-20 balances and allowances. Stability: unstable.
- [`devnet/viem/actions/blockEnv`](viem/actions/blockEnv.md): The next block's environment and the chain id. Stability: unstable.
- [`devnet/viem/actions/deploy`](viem/actions/deploy.md): Deploying artifacts: a plain deploy, a CREATE2 deploy through the deterministic deployer, the address either gives, and etching runtime code. Stability: unstable.
- [`devnet/viem/actions/findErc20BalanceSlot`](viem/actions/findErc20BalanceSlot.md): Finding where an ERC-20 token stores a holder's balance, without changing anything. Stability: unstable.
- [`devnet/viem/actions/fundErc20`](viem/actions/fundErc20.md): Giving an address an exact ERC-20 balance, without a transaction. Stability: unstable.
- [`devnet/viem/actions/impersonation`](viem/actions/impersonation.md): Impersonation: send transactions from any address without its key. Stability: unstable.
- [`devnet/viem/actions/introspection`](viem/actions/introspection.md): Introspection: what the node is and what it holds. Stability: unstable.
- [`devnet/viem/actions/lifecycle`](viem/actions/lifecycle.md): Reorganisations, rollbacks and state dumps. Stability: unstable.
- [`devnet/viem/actions/mining`](viem/actions/mining.md): Mining: blocks on demand, at exact times, and the mining mode. Stability: unstable.
- [`devnet/viem/actions/opStack`](viem/actions/opStack.md): OP Stack deposits on an L2 anvil: the unsigned `0x7E` deposit transaction op-node would derive from an L1 `TransactionDeposited` log, sent as is (`anvil -n optimism` and `-n base` accept it), so the L2 hash is the one viem's `getL2TransactionHashes` predicts. Stability: unstable.
- [`devnet/viem/actions/pool`](viem/actions/pool.md): The transaction pool. Stability: unstable.
- [`devnet/viem/actions/send`](viem/actions/send.md): `send`: one call that sends a transaction, waits for it without polling, and decodes a revert down to the call that failed. Stability: unstable.
- [`devnet/viem/actions/sends`](viem/actions/sends.md): Sends the node signs, or that viem has no action for. Stability: unstable.
- [`devnet/viem/actions/simulateAt`](viem/actions/simulateAt.md): `simulateAt`: calls run at a future block time, without changing anything. Stability: unstable.
- [`devnet/viem/actions/simulation`](viem/actions/simulation.md): Simulation: run transactions against the chain without mining them. Stability: unstable.
- [`devnet/viem/actions/tempo`](viem/actions/tempo.md): Tempo: TIP-20 balances, fee tokens, the fee AMM and the development consensus. Stability: unstable.
- [`devnet/viem/actions/time`](viem/actions/time.md): Time: the node's clock and genesis time. Stability: unstable.
- [`devnet/viem/actions/tracing`](viem/actions/tracing.md): Tracing with Geth's `callTracer`: the tree of calls a transaction made, decoded with the chain's ABI registry (labels, functions and their results, reverts, events), and printed as a tree. Stability: unstable.
- [`devnet/viem/artifact`](viem/artifact.md): Compiled contracts as Foundry and Hardhat write them: one parser for both formats, ABI pinning, and library linking. Stability: unstable.
- [`devnet/viem/chain`](viem/chain.md): viem chain objects for devnet chains. Stability: unstable.
- [`devnet/viem/client`](viem/client.md): The viem client of a devnet chain. Stability: unstable.
- [`devnet/viem/decode`](viem/decode.md): Decoding reverts and logs offline, with the names and ABIs the chain's registry knows: deploys, module contracts, labels. Stability: unstable.
- [`devnet/viem/decorator`](viem/decorator.md): `client.devnet.*`: the anvil methods viem has no action for. Stability: unstable.
- [`devnet/viem/errors`](viem/errors.md): Errors thrown by devnet's viem layer. Stability: unstable.
- [`devnet/viem/registry`](viem/registry.md): Which contract lives at an address: its ABI and a label, for decoding reverts and traces. Stability: unstable.
- [`devnet/viem/rpcLog`](viem/rpcLog.md): The last JSON-RPC calls of a devnet client, for failure reports and debugging. Stability: unstable.
- [`devnet/viem/safeWallet`](viem/safeWallet.md): A Safe multisig on a devnet chain, as an app sees one through Safe{Wallet} over WalletConnect: an EIP-1193 provider whose sends are proposals answered with their `safeTxHash`, which the Safe's owners confirm and which run through `execTransaction` once enough of them have signed. Stability: unstable.
- [`devnet/viem/schema`](viem/schema.md): The JSON-RPC methods of anvil 1.10.1 that viem's `TestRpcSchema` lacks, so `client.request` types them. Stability: unstable.
- [`devnet/viem/signatures`](viem/signatures.md): Looking up unknown selectors in a public signature database: opt-in (decoding is offline unless one is passed), batched, and cached, positive and negative results alike. Stability: unstable.
- [`devnet/viem/transport`](viem/transport.md): The viem transport of a devnet chain. Stability: unstable.
- [`devnet/viem/wallet`](viem/wallet.md): A wallet for one local account on a devnet chain, as an app would see an injected one: an EIP-1193 provider that signs and sends as the account and serves EIP-5792 (`wallet_sendCalls`, `wallet_getCallsStatus`, `wallet_getCapabilities`, `wallet_showCallsStatus`), which anvil does not. Stability: unstable.

## Vitest

- [`devnet/vitest`](vitest.md): Testing with Vitest: the explicit global setup, the fixtures and the descriptor workers receive. Stability: unstable.
- [`devnet/vitest/descriptor`](vitest/descriptor.md): The descriptor the Vitest plugin's global setup provides to workers. Stability: unstable.
- [`devnet/vitest/DevnetTest`](vitest/DevnetTest.md): Devnet layers for `@effect/vitest`: a worker attaches to its slot (or starts a devnet of its own), each test can run isolated with an account of its own, and failing tests carry the devnet report. Stability: unstable.
- [`devnet/vitest/effect`](vitest/effect.md): Testing with `@effect/vitest`: `DevnetTest.layer`, `isolated`, `file`, `attach` and `TestAccount`. Stability: unstable.
- [`devnet/vitest/globalSetup`](vitest/globalSetup.md): The global setup the devnet plugin adds to Vitest: it imports the declaration named in the plugin's options and starts its slots before any worker runs. Stability: unstable.
- [`devnet/vitest/plugin`](vitest/plugin.md): The devnet Vite plugin for Vitest: one devnet per worker slot, started and prewarmed before any worker exists. Stability: unstable.

## Playwright

- [`devnet/playwright`](playwright.md): Testing dApps with Playwright: a global setup that starts one devnet per worker, fixtures that attach each worker to its devnet and isolate every test with a snapshot, and an EIP-1193 test wallet injected into the page (announced through EIP-6963 and as `window.ethereum`), with RPC routing for the dApp's own reads and a browser clock in step with chain time. Stability: unstable.
- [`devnet/playwright/globalSetup`](playwright/globalSetup.md): A Playwright global setup that takes no options: `globalSetup: "devnet/playwright/globalSetup"`, with the declaration named by environment variables. Stability: unstable.

## Modules

- [`devnet/modules/aa`](modules/aa.md): Account abstraction on a devnet chain: the ERC-4337 EntryPoints v0.6–v0.9, an account catalogue (SimpleAccount, Simple7702, Kernel 3.3, Safe 1.4.1 with its 4337 module, Safe7579), Kernel's factory staking and Pimlico's singleton paymasters with deposits, installed once and cached. Stability: unstable.
- [`devnet/modules/canonical`](modules/canonical.md): The singletons real code assumes on every chain: the CREATE2 deployer, Multicall3, Permit2, WETH, the Safe singleton factory and ERC-6492's UniversalSigValidator, at their canonical addresses. Stability: unstable.
- [`devnet/modules/capture`](modules/capture.md): Captured state: the code and storage a set of sample calls reads on a real chain, copied to the same addresses on a devnet chain, so tests run against real contracts without forking at test time. Stability: unstable.
- [`devnet/modules/feeds`](modules/feeds.md): Chainlink price feeds for tests: `AggregatorV3Interface` mocks whose price, freshness and pause state are set by writing their storage, so updates mine no block and time does not move. Stability: unstable.
- [`devnet/modules/relayer`](modules/relayer.md): Cross-chain messaging between the chains of one devnet: OP Stack deposits and withdrawals, Superchain interop, Arbitrum through nitro-devnode, and routes of your own, relayed so the protocols' contracts and viem's actions work unchanged on local anvils. Stability: experimental.
- [`devnet/modules/safe`](modules/safe.md): Safe's contracts of v1.3.0 and v1.4.1 at their canonical addresses, without ERC-4337: the singleton and its L2 variant, the proxy factory, MultiSend, MultiSendCallOnly, the compatibility fallback handler, SignMessageLib and CreateCall. Stability: unstable.
- [`devnet/modules/tokens`](modules/tokens.md): ERC-20 tokens for tests: mock tokens deployed at fixed addresses, or existing tokens adopted by address, with helpers that set balances and allowances without transactions. Stability: unstable.

## Other entry points

- [`devnet/artifacts`](artifacts.md): Loading Foundry and Hardhat artifacts from disk, behind Promises (Node). Stability: unstable.
- [`devnet/assert`](assert.md): Assertions for contract tests, without Effect and without a test framework: Hardhat's names (`revertWithCustomError`, `emitWithArgs`, `balancesHaveChanged`, …) with the client first, plus ERC-20 and ERC-4337 user-operation assertions. Stability: unstable.
- [`devnet/bundler`](bundler.md): A dev bundler behind Promises: an ERC-4337 bundler for any anvil, such as a chain of a running devnet. Stability: unstable.
- [`devnet/docker`](docker.md): Containers, stacks and compose projects behind Promises, on the Docker Engine of this machine. Stability: experimental.
