# Using OP Stack and network presets

Use `opStack` or `base` to run transactions with the corresponding execution rules. If the application calls the
portal or a bridge, also supply the contracts for the parent and child chains.

The bundled `superchain` configuration provides those contracts. A preset is useful when the application already
targets a named network.

## Before you start

- A devnet declaration. See [Declare chains](../01_declare-chains/index.md).
- anvil 1.10.1. `base()` chains need a release build of anvil, which `foundryup --install v1.10.1` installs.

## Declare an OP Stack chain

For a test that estimates the L1 fee you can start with the execution rules alone. A test that deposits through
a portal needs the deployment on the parent chain as well.

An OP Stack chain settles on an Ethereum chain of the same devnet, its `parent`:

```ts
// devnet.config.ts
import { base, defineDevnet, ethereum, opStack } from "devnet"

export default defineDevnet({
  chains: {
    l1: ethereum(),
    op: opStack({ parent: "l1" }),
    base: base({ parent: "l1" })
  }
})
```

- `opStack()` runs `anvil --network optimism` on the `karst` hardfork. `base()` runs `anvil --network base` on
  `denim`. Both mine a block every 2 seconds of chain time.
- Their clients have viem's OP Stack L2 actions, such as `estimateL1Fee` and `buildDepositTransaction`, and
  `client.devnet.injectDeposit` to include a deposit transaction (`0x7E`) by hand.
- The parent's client has viem's L1 actions, such as `depositTransaction` and `proveWithdrawal`.

A chain from `opStack()` starts from an empty genesis: it has the OP Stack's execution rules, but no contracts
at `0x4200…` and no L1 contracts on its parent.

## Get the OP Stack contracts

`superchain()` from `devnet/modules/relayer` gives an L1 and up to five L2s from a bundled op-deployer genesis,
with every contract in place:

```ts
// devnet.superchain.ts
import { defineDevnet, ethereum, opStack } from "devnet"
import { superchain } from "devnet/modules/relayer"

const op = superchain({ l2: [901, 902] })

export default defineDevnet({
  chains: {
    l1: ethereum(op.l1),
    op: opStack({ parent: "l1", ...op.l2[901] }),
    op2: opStack({ parent: "l1", ...op.l2[902] })
  }
})
```

Compare the two kinds of chain:

```ts
// predeploys.ts
import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"
import { superchain } from "devnet/modules/relayer"

const op = superchain({ l2: [901] })
const predeploys = {
  L1Block: "0x4200000000000000000000000000000000000015",
  L2ToL1MessagePasser: "0x4200000000000000000000000000000000000016",
  CrossL2Inbox: "0x4200000000000000000000000000000000000022"
} as const

await using devnet = await createDevnet(defineDevnet({
  chains: { l1: ethereum(op.l1), op: opStack({ parent: "l1", ...op.l2[901] }), plain: opStack() }
}))

for (const [name, address] of Object.entries(predeploys)) {
  const onSuperchain = await devnet.op.client.getCode({ address })
  const onPlain = await devnet.plain.client.getCode({ address })
  console.log(name, onSuperchain !== undefined, onPlain !== undefined)
}
console.log(devnet.op.chainId, Object.keys(devnet.op.chain.contracts ?? {}))
```

```text
L1Block true false
L2ToL1MessagePasser true false
CrossL2Inbox true false
901 [
  'gasPriceOracle',
  'l1Block',
  'l2CrossDomainMessenger',
  'l2Erc721Bridge',
  'l2StandardBridge',
  'l2ToL1MessagePasser',
  'multicall3',
  'portal',
  'l1StandardBridge',
  'disputeGameFactory'
]
```

- The L1 is chain 900 and holds the real OP Stack L1 contracts: portal, messengers, bridges, dispute game factory.
- Each L2 (901 to 905) holds the predeploys, interop's included.
- Each L2 carries `l1Contracts`, which devnet adds to its viem chain, so viem's L1 and L2 actions find the portal and
  bridges without addresses.

Deposits and withdrawals still need something to carry them between chains, as op-node does on a real network.
See [Relay OP Stack deposits and withdrawals](../../07_cross-chain/01_relay-op-stack-deposits-and-withdrawals/index.md).

## Start a real chain from a preset

A **preset** declares a real chain: its chain id, its viem chain and the hardfork active on its mainnet:

```ts
// devnet.presets.ts
import { defineDevnet, ethereum, preset, presets } from "devnet"

export default defineDevnet({
  chains: {
    l1: ethereum(),
    unichain: preset(presets.unichain, { parent: "l1" }),
    mantle: preset(presets.mantle, { parent: "l1" }),
    linea: preset(presets.linea)
  }
})
```

```ts
// presets.ts
import { createDevnet } from "devnet"
import config from "./devnet.presets.ts"

await using devnet = await createDevnet(config)

for (const chain of [devnet.unichain, devnet.mantle, devnet.linea]) {
  console.log(chain.name, chain.chainId, chain.hardfork)
}
```

```text
[05:33:32.162] WARN (#14): devnet: chain "linea" caveat preset/evm-equivalent: the chain's own precompiles and system contracts are not emulated
[05:33:32.346] WARN (#13): devnet: chain "mantle" caveat mantle/gas-token: MNT as the gas token is not emulated
[05:33:32.346] WARN (#13): devnet: chain "mantle" caveat mantle/upgrades: Mantle runs Osaka's EVM on OP rules up to Jovian; the karst pin matches its EVM, not its derivation
unichain 130 optimism:karst
mantle 5000 optimism:karst
linea 59144 ethereum:osaka
```

[`preset`](../../../reference/devnet.md#preset) takes the chain id from the preset, so `chainId` is not an option.
`hardfork` overrides the pin with a hardfork of the preset's family, and is a type error for another family.

Each preset's caveats are logged as warnings once per chain when it starts. `presets.unichain.source` names
where the pin comes from, such as the chain's superchain-registry config.

The catalogue, pinned as of December 2026:

| Preset       | Family     | Chain id | Hardfork | What anvil does not emulate                      |
| ------------ | ---------- | -------- | -------- | ------------------------------------------------ |
| `unichain`   | `opStack`  | 130      | `karst`  | The OP Stack gaps in "Know what anvil emulates"  |
| `ink`        | `opStack`  | 57073    | `karst`  | The same                                         |
| `worldchain` | `opStack`  | 480      | `karst`  | The same                                         |
| `mantle`     | `opStack`  | 5000     | `karst`  | The same, and MNT as the gas token               |
| `linea`      | `ethereum` | 59144    | `osaka`  | The chain's own precompiles and system contracts |
| `scroll`     | `ethereum` | 534352   | `osaka`  | The same                                         |
| `bnb`        | `ethereum` | 56       | `osaka`  | The same                                         |
| `polygon`    | `ethereum` | 137      | `osaka`  | The same                                         |
| `avalanche`  | `ethereum` | 43114    | `cancun` | The same                                         |
| `arbitrum`   | `ethereum` | 42161    | `osaka`  | ArbSys and ArbGasInfo; fork only                 |

The `ethereum`-family presets are EVM-equivalent: anvil runs Ethereum's rules at the hardfork whose EVM the
chain matches. Code that uses only the EVM behaves as on the real chain. Code that calls the chain's own
precompiles or system contracts does not.

## Fork Arbitrum

anvil cannot start Arbitrum from genesis, so `arbitrum` needs a fork source:

```ts
// devnet.arbitrum.ts
import { defineDevnet, fork, preset, presets } from "devnet"

const url = process.env.ARB_RPC
if (url === undefined) throw new Error("set ARB_RPC to an Arbitrum One RPC URL")

export default defineDevnet({
  chains: {
    arb: preset(presets.arbitrum, { source: fork({ url, blockNumber: 280_000_000n }) })
  }
})
```

Without `source`, the declaration is a type error, and a declaration built at run time throws a
`DeclarationError`. anvil answers a few ArbSys reads on an Arbitrum fork, such as `arbBlockNumber`, but devnet
does not emulate ArbSys or ArbGasInfo: do not rely on them. For Arbitrum's own node in Docker, see [Relay Arbitrum messages](../../07_cross-chain/03_relay-arbitrum-messages/index.md). For fork sources, see [Fork a live chain](../02_fork-a-live-chain/index.md).

## Execution rules and predeploys

anvil's OP Stack and Base networks run the OP Stack's execution rules for the chain's hardfork and accept
deposit transactions. They do not run the rest of a rollup:

- **No L1 data fee.** Receipts carry no `l1Fee`. On a chain from `opStack()` the `GasPriceOracle` has no code, so
  `estimateL1Fee` fails with `returned no data ("0x")`. On a `superchain()` L2 it answers `0n`.
- **No blobs on `opStack`.** anvil's OP Stack network rejects blob transactions.
- **No derivation.** Nothing reads the L1: deposits, withdrawals and interop messages move only when the
  [relayer](../../07_cross-chain/01_relay-op-stack-deposits-and-withdrawals/index.md) carries them.
- **No sequencer, batcher or fault proofs.** Every chain is a local anvil that mines on its own. Proven withdrawals use
  a devnet dispute game instead of a real proof.

`Family.opStack.caveats` and a preset's `caveats` list these gaps as data, under ids such as `op/no-l1-fee`.

## Common errors

### `DeclarationError` naming Arbitrum

`preset(presets.arbitrum)` was declared without `source: fork({ url })`. anvil can only fork Arbitrum.

### `estimateL1Fee` returned no data

The chain comes from `opStack()` and has no `GasPriceOracle`. Use a `superchain()` L2, or leave the L1 fee out
of the test.

### `FamilyUnavailable` for a `base` chain

The anvil binary is not a release build. Install one with `foundryup --install v1.10.1`, or use `opStack()`.

### `InvalidConfig` naming the hardfork

The hardfork is not one of the family's. OP Stack hardforks run from `bedrock` to `lagoon`; Ethereum names such
as `prague` are not among them.

## Related guides

- [Relay OP Stack deposits and withdrawals](../../07_cross-chain/01_relay-op-stack-deposits-and-withdrawals/index.md)
- [Relay Superchain interop messages](../../07_cross-chain/02_relay-superchain-interop-messages/index.md)
- [Fork a live chain](../02_fork-a-live-chain/index.md)
- [examples/cross-chain](https://github.com/envoy1084/devnet/tree/main/examples/cross-chain)
