# devnet/effect

Every `devnet/effect/*` module as a namespace.

```ts
import { … } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](README.md) · [Guides](../README.md) · [Modules](#modules)

## Modules

- [`Accounts`](effect/Accounts.md): Accounts for tests: a key of its own per test, funded without a transaction.
- [`Alto`](effect/Alto.md): Pimlico's Alto as the `aa` module's bundler (`Bundler.alto(options)`): the user's `@pimlico/alto` 0.0.21, started next to the chain and patched in memory for anvil.
- [`Anvil`](effect/Anvil.md): Starting anvil from a chain's description.
- [`AnvilOptions`](effect/AnvilOptions.md): Typed options for every flag of anvil 1.10.1.
- [`Artifact`](effect/Artifact.md): Loading Foundry and Hardhat artifacts as effects: the loaders of `devnet/artifacts`, failing with a `DevnetError` whose reason is `ArtifactInvalid`.
- [`Assert`](effect/Assert.md): The assertions of `devnet/assert` as effects on a chain: the same names and checks, with the chain instead of a client.
- [`Backend`](effect/Backend.md): Backends run the chain nodes of a devnet.
- [`Binary`](effect/Binary.md): Finding and checking the binaries a devnet runs.
- [`Bundler`](effect/Bundler.md): The bundler behind the `aa` module, as a declaration (`Bundler.dev(options)`) and the contract its backends implement: the in-process dev bundler is built in; Alto and Rundler register their own backends.
- [`Chain`](effect/Chain.md): The chains of a devnet: how to declare one, and the handle of one that runs.
- [`ChainClock`](effect/ChainClock.md): The devnet clock: chain time as a pure function of what tests do.
- [`Compose`](effect/Compose.md): Docker Compose projects, run through the `docker compose` CLI for the length of a scope.
- [`Container`](effect/Container.md): Containers as data, run in a scope.
- [`ContractRef`](effect/ContractRef.md): Contract references: the address, ABI and label of a contract a setup module deployed or adopted.
- [`DevBundler`](effect/DevBundler.md): The dev bundler: an ERC-4337 bundler for tests, in the same process as the devnet.
- [`Devnet`](effect/Devnet.md): A devnet: several chains, declared once, started together.
- [`DevnetError`](effect/DevnetError.md): Errors raised while managing a devnet.
- [`Docker`](effect/Docker.md): The Docker Engine, reached over its unix socket with no dependency beyond `effect` and the HTTP client of `@effect/platform-node`: socket discovery, API version negotiation, and the Engine endpoints devnet's containers, stacks and compose projects use.
- [`Family`](effect/Family.md): Chain families: what kind of chain anvil emulates.
- [`Hardfork`](effect/Hardfork.md): Hardforks per chain family, as anvil names them.
- [`Isolation`](effect/Isolation.md): Isolation: everything a devnet snapshots and reverts together.
- [`Logs`](effect/Logs.md): Line logs of the processes a devnet runs.
- [`Module`](effect/Module.md): Process modules: processes that run next to a devnet's chains, such as a bundler, a relayer or an indexer.
- [`Platform`](effect/Platform.md): The services a devnet needs from the machine it runs on, as layers: Node's processes, files and HTTP, the binary resolver, ports, the process backend and sidecars, and Docker for declarations that run containers.
- [`Ports`](effect/Ports.md): Ports of the processes a devnet runs.
- [`Readiness`](effect/Readiness.md): Checks that decide when a started process is ready.
- [`Redaction`](effect/Redaction.md): Secrets to keep out of logs, errors and test output.
- [`Relayer`](effect/Relayer.md): The relayer of a devnet: the messages its routes observed, their deliveries, and how and when it relays.
- [`ResourceBudget`](effect/ResourceBudget.md): A budget for the processes a devnet runs at once.
- [`Route`](effect/Route.md): Routes: how the relayer moves one kind of message from one chain to another.
- [`Rundler`](effect/Rundler.md): Alchemy's Rundler 0.11 as the `aa` module's bundler (`Bundler.rundler(options)`): the release binary, sha256-pinned and downloaded on first use (or `DEVNET_RUNDLER_BINARY`), one process per EntryPoint behind one URL.
- [`SetupModule`](effect/SetupModule.md): Setup modules: chain state prepared by code, once per chain, cached, and exposed to every process with types.
- [`Sidecar`](effect/Sidecar.md): Sidecars are the helper processes a devnet runs next to its chains: bundlers such as Alto and Rundler, databases, explorers.
- [`Snapshot`](effect/Snapshot.md): Snapshots: the devnet rewound instead of restarted.
- [`Source`](effect/Source.md): Where a chain's state starts from.
- [`Stack`](effect/Stack.md): Several containers as one: services on a network of their own, reaching each other by name, started in dependency order and stopped in reverse.
- [`StateFile`](effect/StateFile.md): State files: a chain's accounts and head, saved to disk and loaded back.
- [`Tempo`](effect/Tempo.md): Tempo chains as effects: fee tokens funded without a transaction, the account that sponsors fees, TIP-20 tokens and the development consensus identity.
- [`Trace`](effect/Trace.md): Traces and revert decoding as effects on a chain: the decoded call trees of `devnet/viem`, and `formatTrace` to print them.
- [`Units`](effect/Units.md): Units for anvil options, as branded numbers.
