# Checking ERC-7562 validation rules

Use full validation to find accesses that a bundler can reject during account creation, account validation or
paymaster validation. A call can execute successfully on chain and still fail the rules for admission to a
public mempool.

When debugging one operation, inspect the validation result before changing the call or raising its gas limits.

## Before you start

- A chain with the `aa` module, or a standalone dev bundler. See [Send user operations](../01_send-user-operations/index.md) and
  [Run a standalone bundler](../05_run-a-standalone-bundler/index.md).

## Turn on full validation

Run validation against the chain and EntryPoint used to build the operation. Changing the deployment changes the
code and storage the validator observes.

By default the dev bundler validates with the EntryPoint only: signature, prefund, nonce and validity window. It
does not apply ERC-7562, so code a public mempool refuses still lands. Declare the bundler with `validation:
"full"`:

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"
import { Bundler } from "devnet/effect"
import { aa } from "devnet/modules/aa"

export const Local = defineDevnet({
  chains: { l1: ethereum() },
  modules: [aa({ chains: ["l1"], bundler: Bundler.dev({ validation: "full" }) })]
})
```

In **full validation**, the bundler traces each operation's validation with a JavaScript tracer anvil runs,
applies ERC-7562's rules to the trace, and tracks reputation. `eth_sendUserOperation` refuses the first
violation with code `-32502` and a message that names the entity and the rule:

```text
user operation rejected (-32502): paymaster uses banned opcode: TIMESTAMP (OP-011)
```

## Check one operation in a test

`devnet.l1.aa.bundler.validate` runs full validation on a signed user operation without sending it, whatever the
bundler's mode. [`userOpCompliant`](../../../reference/assert.md#useropcompliant) from `devnet/assert` turns the
report into an assertion:

```ts
// test/compliance.ts
import { createDevnet } from "devnet"
import { userOpCompliant } from "devnet/assert"
import type { UserOperation } from "viem/account-abstraction"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)

const owner = await devnet.accounts.derive("erc-7562: owner", { fund: false })
const account = await devnet.l1.aa.accounts.simple({ owner })
const bundler = devnet.l1.aa.bundler!

// viem types every prepared field as optional; at run time the operation is complete.
const prepared = (await bundler.client({ account, sponsor: true }).prepareUserOperation({
  calls: [{ to: "0x000000000000000000000000000000000000dEaD" }]
})) as UserOperation
const userOperation = { ...prepared, signature: await account.signUserOperation(prepared) }

const report = await userOpCompliant(bundler, userOperation, { entryPoint: account.entryPoint.address })

report.ok // => true
report.entities.map((entity) => [entity.role, entity.staked])
// => [["account", false], ["factory", false], ["paymaster", true]]
```

The report lists each entity with its stake, the validity window, and the trace's size. Validation alone admits
nothing, so it changes neither the mempool nor reputation.

When validation breaks a rule, `userOpCompliant` throws a `DevnetAssertionError` that lists every violation. For
a paymaster that reads `block.timestamp` while it validates, the error is:

```text
DevnetAssertionError: userOpCompliant: expected no ERC-7562 violations, got 1:
  - paymaster uses banned opcode: TIMESTAMP (OP-011)
```

Call `bundler.validate(userOperation, { entryPoint })` instead to read the violations without throwing. Each one
has its `rule`, `entity`, `code` and `message`, and a `detail` such as the opcode or the storage slot. The
EntryPoint refusing the operation, with an `AAxx` reason, rejects with `UserOperationFailed` from either call.

## Validate over JSON-RPC

Tools outside TypeScript call `devnet_validateUserOperation` on the bundler's URL. Its parameters are the user
operation in its JSON-RPC form and the EntryPoint address, and it answers with the same report, its quantities
as hex. The URL is `devnet.l1.aa.bundler.url`, or the one `devnet bundler` prints.

## Using Effect

[`DevBundler.validate`](../../../reference/effect/DevBundler.md#validate) is the same check on a bundler from
`DevBundler.make`:

```ts
// test/validate-effect.ts
import { DevBundler, Devnet } from "devnet/effect"
import { Effect } from "effect"
import type { UserOperation } from "viem/account-abstraction"

import { Local } from "./devnet.ts"

export const violationsOf = (userOperation: UserOperation) =>
  Effect.gen(function*() {
    const l1 = yield* Devnet.chain(Local, "l1")
    const bundler = yield* DevBundler.make({ rpc: l1, validation: "full", http: false })
    const report = yield* DevBundler.validate(bundler, userOperation, {
      entryPoint: l1.aa.entryPoints["0.9"].address
    })
    return report.violations.map((violation) => `${violation.rule}: ${violation.message}`)
  })
```

## What full validation checks

| Rules                                                                  | What is checked                                                                                      |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| OP-011, 012, 013, 020, 031, 032, 041, 042, 051–055, 061, 062, 070, 080 | Banned opcodes, creations, calls to code-less addresses and the EntryPoint, value calls, precompiles |
| STO-021, 022, 031–033                                                  | Storage access by entity and stake, with associated slots found from the traced `KECCAK256` inputs   |
| STO-040, AUTH-040, EREP-010, LIM-070                                   | At admission: entities that are another operation's sender, one delegate per sender, deposits, gas   |
| STO-041, GREP-010, GREP-020                                            | At bundling: associated storage across senders, throttled and banned entities                        |
| COD-010, EREP-015, 020, 030, 055, GREP-040                             | The second validation at bundle time: changed code, a changed context size, and who is penalized     |
| GREP-050, UREP-010, UREP-020                                           | Reputation and the limits on unstaked entities                                                       |
| EREP-040, EREP-050, AUTH-030                                           | Staked aggregators, no context from unstaked paymasters, EIP-7702 accounts only as their own sender  |

An entity is **staked** when its EntryPoint stake is at least 1 ether with an unstake delay of at least 86,400
seconds. The `aa` module stakes its paymasters and Kernel's factory.

Reputation runs on chain time: `opsSeen` and `opsIncluded` decay by 23/24 for every hour of chain time, so
`devnet.clock.advance` decays them, and they revert with the devnet. A sender counts only when it is staked.

## What it does not check

- EREP-070 and LIM-010 to LIM-060 are not implemented.
- The P2P and alternative mempool rules do not apply to a local bundler.
- The default `validation: "entrypoint"` checks no ERC-7562 rule. `validate` and `userOpCompliant` always run full
  validation.
- Alto and Rundler apply their own rules in safe mode; `validate` on them fails with `Unsupported`. See
  [Use Alto or Rundler](../04_use-alto-or-rundler/index.md).

## Configuration options

`Bundler.dev({ compliance })` and `createDevBundler({ compliance })` tune full validation:

| `compliance` option | Default    | Meaning                                                                                   |
| ------------------- | ---------- | ----------------------------------------------------------------------------------------- |
| `collector`         | `"js"`     | anvil's JavaScript tracer, or `"struct"` for the struct logger (slower and larger)        |
| `minStake`          | 1 ether    | The least stake, in wei, that counts as staked                                            |
| `minUnstakeDelay`   | 86,400     | The least unstake delay, in seconds, that counts as staked                                |
| `precompiles`       | `"chain"`  | The precompiles validation may call; `"chain"` takes those the chain's `eth_config` lists |
| `reputation`        | `true`     | `false` keeps every entity `ok`                                                           |
| `limits`            | ERC values | ERC-7562's reputation and mempool constants                                               |

## Bundler conformance

devnet tests the dev bundler against the [ERC-4337 bundler specification suite](https://github.com/eth-infinitism/bundler-spec-tests/tree/17bd608d96bc4676a5fdb9fda1a5d9dfaac0a38e)
on Anvil with EntryPoint v0.8. The [spec test profile](../../../reference/effect/DevBundler.md#spectestprofile)
uses full validation, manual bundling and a two-second minimum unstake delay. With this profile the dev bundler
passed all 473 tests that ran at the pinned revision. The upstream suite skipped 13 tests.

Use this profile to reproduce a spec test. For an application test that needs ERC-7562 checks, set
`validation: "full"` and keep the normal staking and bundling settings. See [the limits of full validation](#what-it-does-not-check)
when deciding which checks to run against a production bundler.

## Common errors

### `-32502`: a banned opcode or storage access

The message names the entity and the rule: `paymaster uses banned opcode: TIMESTAMP (OP-011)`. Move the check
out of validation, or into the execution phase, where ERC-7562 does not apply.

### `-32505`: an entity must be staked

Staking the entity would allow the access or the extra mempool entries: `factory 0x… must be staked to have more
than 10 user operations in the mempool (UREP-020)`. Stake it on the EntryPoint with at least `minStake` and
`minUnstakeDelay`.

### `-32504`: an entity is throttled or banned

Its operations were seen far more often than included (GREP-010, GREP-020). Clear reputation with
`bundler.reputation.clear()` on a standalone bundler, or turn it off with `compliance: { reputation: false }`.

### `-32508`: the paymaster's deposit is too low

The deposit does not cover every queued operation the paymaster may pay for (EREP-010). The mock paymaster tops
its deposit up before it signs; a paymaster of your own needs a larger deposit.

### `UserOperationFailed` from `validate`

The EntryPoint refused the operation before any rule was checked, with an `AAxx` reason such as `AA23 reverted`.
Fix the signature, nonce or prefund first. See [Send user operations](../01_send-user-operations/index.md#common-errors).

## Related guides

- [Use Alto or Rundler](../04_use-alto-or-rundler/index.md)
- [Run a standalone bundler](../05_run-a-standalone-bundler/index.md)
- [Assert on chain results](../../05_contracts/04_assert-on-chain-results/index.md)
