# Testing sponsorship policies

To test a gasless action, start with a smart account that has no native balance. Make a call that sends no
native value, then check which paymaster sponsored the operation.

You can change a policy for a single test. For example, allow the first operation and check what the application
does when the next request exceeds the quota.

Start with [a chain that has the `aa` module](../01_send-user-operations/index.md).

## Sponsor an operation

To distinguish a policy rejection from a failure in the account, first submit the same call under a policy that
permits it. The rejection should identify the policy that declined the request.

The `aa` module starts a mock ERC-7677 paymaster on each of its chains unless you pass `paymaster: false`. It
signs for Pimlico's singleton paymasters, one per EntryPoint version, each with 1,000 ether deposited. Pass
`sponsor` to pay through it:

```ts
// test/sponsor.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() }, modules: [aa({ chains: ["l1"] })] }))

const owner = await devnet.accounts.derive("paymaster: owner", { fund: false })
const account = await devnet.l1.aa.accounts.simple({ owner })

const { receipt } = await devnet.l1.aa.sendUserOperation({
  account,
  calls: [{ to: "0x000000000000000000000000000000000000dEaD" }],
  sponsor: true
})

receipt.paymaster === devnet.l1.aa.paymaster!.addresses["0.9"] // => true
await devnet.l1.client.getBalance({ address: account.address }) // => 0n
```

| `sponsor`             | Who pays                                                     |
| --------------------- | ------------------------------------------------------------ |
| `false` (the default) | The account, from its own balance                            |
| `true`                | The paymaster, under the first policy                        |
| `{ policy: "trial" }` | The paymaster, under the policy with that id                 |
| `{ token: address }`  | The account, in an ERC-20 token the paymaster is set up with |

`devnet.l1.aa.bundler.client({ account, sponsor })` takes the same values for viem's `BundlerClient`. Code that
builds its own paymaster client points it at `devnet.l1.aa.paymaster.url`, which serves
`pm_getPaymasterStubData`, `pm_getPaymasterData`, `pm_sponsorUserOperation`, `pm_validateSponsorshipPolicies`
and `pimlico_getTokenQuotes`.

The paymaster checks its deposit before it signs. A deposit below 10 ether is raised back to 1,000 ether in
storage, without a block, so sponsored operations never fail for want of a deposit.

## Declare policies

A **policy** decides which operations the paymaster sponsors. The default is one policy, `{ id: "devnet",
sponsor: "always" }`. Declare your own under `paymaster.policies`:

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"

export const blocked = new Set<string>()

export const Local = defineDevnet({
  chains: { l1: ethereum() },
  modules: [
    aa({
      chains: ["l1"],
      paymaster: {
        policies: [
          { id: "devnet", sponsor: "always" },
          { id: "trial", sponsor: "always", maxOps: 1 },
          { id: "team", sponsor: "always", senders: ["0xd9D5C34B65BB9d4A0A600ba32282071ed2318799"] },
          { id: "allowlist", sponsor: ({ userOperation }) => !blocked.has(String(userOperation.sender).toLowerCase()) }
        ]
      }
    })
  ]
})
```

| Field     | Meaning                                                                               |
| --------- | ------------------------------------------------------------------------------------- |
| `id`      | The name `sponsor: { policy }` selects                                                |
| `sponsor` | `"always"`, `"never"`, or a function of the request that returns a boolean or Promise |
| `senders` | Sponsors only these senders                                                           |
| `maxOps`  | Sponsors at most this many operations per isolation scope, that is per test           |

A `sponsor` function receives a [`SponsorRequest`](../../../reference/modules/aa.md#sponsorrequest): the user
operation in its JSON-RPC form, the EntryPoint, the chain id and the ERC-7677 context. `sponsor: true` uses the
first policy.

## See a policy decline

A declined operation is refused before it is sent. The error names the policy:

```ts
// test/decline.ts
import { createDevnet, isDevnetError } from "devnet"
import assert from "node:assert/strict"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)

const send = async (label: string) => {
  const owner = await devnet.accounts.derive(label, { fund: false })
  const account = await devnet.l1.aa.accounts.simple({ owner })
  return devnet.l1.aa.sendUserOperation({
    account,
    calls: [{ to: "0x000000000000000000000000000000000000dEaD" }],
    sponsor: { policy: "trial" }
  })
}

await send("trial: first")
await assert.rejects(
  send("trial: second"),
  (error) => isDevnetError(error) && error.reason._tag === "RpcFailed" && error.message.includes("policy \"trial\"")
)
```

The paymaster answers a declined request with JSON-RPC error `-32000` and the policy's id as `data.policy`. The
reason is `RpcFailed`, because the refusal reaches devnet through viem's client.

`maxOps` counts per isolation scope: the count reverts with the devnet, so each test starts from zero. See
[Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md).

## Change a policy in one test

`devnet.l1.aa.paymaster.setPolicy` replaces the policy with the same id, or adds one. The change lasts until the
devnet reverts:

```ts
// test/set-policy.ts
import { createDevnet } from "devnet"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)

{
  await using _isolation = await devnet.isolate()
  await devnet.l1.aa.paymaster!.setPolicy({ id: "devnet", sponsor: "never" })
  // sponsor: true is declined here: paymaster: policy "devnet" declined
}
// the declared policy is back: sponsor: true is sponsored again
```

Under the Vitest integration every test runs in its own isolation scope, so a `setPolicy` ends with its test.

> [!WARNING]
> **A Vitest worker cannot set a policy with a `sponsor` function.** The paymaster runs in the main process and
> workers reach it over HTTP, so `setPolicy` with a function fails with `Unsupported` there. Use `"always"` or
> `"never"` with `senders` and `maxOps` in tests, and declare function policies in the declaration, where they run in
> the main process.

## Charge an ERC-20 token

In ERC-20 mode the paymaster pays the gas and takes a token from the account in exchange. List the tokens with
their price, in token units per ether:

```ts
// test/token-devnet.ts
import { defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"
import { tokens } from "devnet/modules/tokens"

// The tokens module's USDC with 6 decimals; its CREATE2 address is the same on every chain.
export const usdc = "0x0eb7915C99D8CC98a4c190eE9e181DF8a6fC3cff"

export const TokenPaid = defineDevnet({
  chains: { l1: ethereum() },
  modules: [
    tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } }),
    aa({
      chains: ["l1"],
      // 3,000 USDC per ether
      paymaster: { erc20: { tokens: { USDC: { address: usdc, exchangeRate: 3_000_000_000n } } } }
    })
  ]
})
```

The account needs the token and an allowance for the paymaster:

```ts
// test/token.ts
import { createDevnet } from "devnet"

import { TokenPaid, usdc } from "./token-devnet.ts"

await using devnet = await createDevnet(TokenPaid)

const owner = await devnet.accounts.derive("token: owner", { fund: false })
const account = await devnet.l1.aa.accounts.simple({ owner })
const paymaster = devnet.l1.aa.paymaster!.addresses["0.9"]!
const amount = devnet.l1.tokens.units("USDC", "100")

await devnet.l1.tokens.fund(account.address, { USDC: amount })
await devnet.l1.tokens.approve(account.address, paymaster, { USDC: amount })

const { receipt } = await devnet.l1.aa.sendUserOperation({
  account,
  calls: [{ to: "0x000000000000000000000000000000000000dEaD" }],
  sponsor: { token: usdc }
})

receipt.success // => true
await devnet.l1.tokens.balances(account.address) // => { USDC: 97818694n }
```

The paymaster's owner receives the USDC. `pimlico_getTokenQuotes` returns the configured `exchangeRate`, so the
cost in tokens is predictable. See [Add tokens and price feeds](../../04_accounts/03_add-tokens-and-price-feeds/index.md) for the `tokens` module.

## Configuration options

| `paymaster` option | Default                                        | Meaning                                                   |
| ------------------ | ---------------------------------------------- | --------------------------------------------------------- |
| `policies`         | `[{ id: "devnet", sponsor: "always" }]`        | The sponsorship policies, first one for `sponsor: true`   |
| `erc20.tokens`     | none                                           | Tokens accepted in ERC-20 mode, with their `exchangeRate` |
| `deposit`          | `{ initial: 1000 ether, threshold: 10 ether }` | The deposit each paymaster starts with and tops up to     |
| `validity`         | `{ validAfter: 0, validUntil: 0 }`             | The window signed into `paymasterData`, in chain time     |
| `sponsor`          | none                                           | The `sponsor` name and icon ERC-7677 stub data returns    |

See [`PaymasterOptions`](../../../reference/modules/aa.md#paymasteroptions) and
[`Policy`](../../../reference/modules/aa.md#policy).

## Common errors

### `RpcFailed`: `policy "devnet" declined`

The policy's `sponsor` is `"never"`, or its function returned `false`. Check the policy `sponsor: true` selects:
it is the first one declared.

### `RpcFailed`: `does not sponsor 0x…`

The sender is not in the policy's `senders`. A counterfactual account's address comes from its owner and index,
so a new owner gives a new sender.

### `RpcFailed`: `sponsored its 1 operations`

The policy reached `maxOps` in this isolation scope. Raise `maxOps`, or use another policy for the extra
operations.

### `RpcFailed` with `-32602`: `no sponsorship policy "nope"`

`sponsor: { policy }` names a policy the paymaster does not have. Policy ids are case-sensitive.

### `Unsupported`: `a sponsor function is not supported by a test worker`

`setPolicy` was called with a function in a Vitest worker. Use `"always"` or `"never"`, or move the function
into the declaration.

## Related guides

- [Validate user operations with ERC-7562](../03_validate-user-operations-with-erc-7562/index.md)
- [Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md)
- [Test with Vitest](../../02_testing/02_test-with-vitest/index.md)
