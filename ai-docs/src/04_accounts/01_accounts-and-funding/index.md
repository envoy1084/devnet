# Accounts and funding

Use the `account` fixture for the user interacting with your application. The fixture derives a key for each
test and funds it on each chain. This lets you assert on the user's nonce or balance without depending on the
order in which the tests run.

For an address that needs to be known when you deploy a contract, such as the owner of a vault, you can use one
of the dev accounts.

```ts
// accounts.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))

devnet.accounts[0]!.address // => "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", a dev account
const alice = await devnet.accounts.derive("transfers: alice")
alice.address // => "0x5ceAdc779E127FD51CD671c4008f4EF77735123E", the same in every run
await devnet.l1.client.getBalance({ address: alice.address }) // => 100000000000000000000n, 100 ether
await devnet.l1.client.getBlockNumber() // => 0n: funding mined no block
```

## Dev accounts

`devnet.accounts` holds anvil's ten dev accounts, each with 10,000 ether on every chain, as viem
`PrivateKeyAccount`s.
Each chain's `client` signs with the first one by default. The declaration's `accounts` option changes their
`count`,
`mnemonic` and `balance`.

Their keys come from anvil's public test mnemonic. They are fine for local chains and must never hold real funds.

Dev accounts are shared state. Two tests that send from the same dev account share its nonce and its balance,
and one
test's transfer changes what the other reads.

## A key per test

`devnet.accounts.derive(label)` returns a key of the label's own, funded with 100 ether on every chain. The key is
keccak256 of the devnet's `id`, the label and an index, so:

- The same label gives the same key in every run of the same devnet, so failures reproduce.
- Different labels never share a key, and no derived key collides with a dev account.
- `{ index: 1 }` gives a second key for the same label.

`fund` chooses the chains and amounts (`{ chains: ["l1"], ether: parseEther("5") }`), and `fund: false` funds
nothing.
The Vitest and Playwright integrations derive a fresh `account` for every test, repeat and retry. See
[Test with Vitest](../../02_testing/02_test-with-vitest/index.md).

## Funding without transactions

Every funding call writes state directly:

- `setBalance` and `fund({ ether })` set an ether balance with `anvil_setBalance`.
- `fund({ tokens })` and `dealErc20` set an exact ERC-20 balance. devnet finds the token's balance slot itself, checking
  each candidate with an `eth_call` override so nothing is written until the right one is found. It handles proxies,
  Vyper's layout and packed balances, and falls back to anvil's `anvil_dealERC20` and the token's own `mint`.
- `setAllowance` sets and checks an ERC-20 allowance.

None of them mines a block, so a test that asserts block numbers stays exact. A service that reads state by block
number needs one: `fund({ mine: true })` mines it. A token's `totalSupply` does not change when a balance slot is
written. See [Fund accounts and tokens](../02_fund-accounts-and-tokens/index.md).

## Impersonation

`impersonate({ address })` sends from any address without its key, until you dispose it:

```ts
// impersonate.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { parseEther } from "viem"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
const treasury = "0x8ba1f109551bD432803012645Ac136ddd64DBA72"

{
  await using whale = await devnet.l1.impersonate({ address: treasury, lendEther: parseEther("1") })
  await devnet.l1.send({ account: whale, to: devnet.accounts[1]!.address, value: parseEther("0.5") })
}
```

`lendEther` adds ether for the impersonated sends, and disposing sets the balance back to what it was before,
including
any ether those sends moved out. A revert stops every impersonation.

## Fee tokens on Tempo

A Tempo chain pays fees in a TIP-20 fee token, PathUSD unless `tempo({ feeToken })` names another. Ether alone
cannot
pay for a transaction there, so `derive` also funds the fee token: by default the ether amount at the token's 6
decimals, 100 tokens for 100 ether. `fund: { feeToken }` sets another amount. The chain's `tempo` handle funds and
switches fee tokens without transactions. See [Use Tempo](../../03_chains/04_use-tempo/index.md).

## With Effect

[`Accounts.derive`](../../../reference/effect/Accounts.md#derive) is the same call as an effect:

```ts
// accounts-effect.ts
import { Accounts, Chain, Devnet } from "devnet/effect"
import { Effect } from "effect"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}

export const alice = Effect.gen(function*() {
  return yield* Accounts.derive(Local, "transfers: alice")
})
```

## Related guides

- [Fund accounts and tokens](../02_fund-accounts-and-tokens/index.md): ether, ERC-20s and allowances.
- [Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md): why balances reset between tests.
- [Keep parallel tests reliable](../../02_testing/06_keep-parallel-tests-reliable/index.md): accounts per test in practice.
