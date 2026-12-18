# devnet/effect/Accounts

Accounts for tests: a key of its own per test, funded without a transaction.

Tests that share dev accounts share their nonces and balances. `derive` gives each label (a test's name) its own
key, the same in every run of the same devnet, funded on the chains it needs. Keys are domain-separated, so they
never collide with dev accounts or keys devnet derives for other purposes.

```ts
import { Accounts } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### derive

Since 0.0.1. Stability: unstable.

Derives a key for a label and funds it (100 ether on every chain by default).

```ts
declare function derive<D extends Devnet.Devnet.Any>(
  devnet: D,
  label: string,
  options?: DeriveOptions<Devnet.Devnet.ChainName<D>>
): Effect.Effect<PrivateKeyAccount, DevnetError.DevnetError, DevnetServiceId<Devnet.Devnet.Identifier<D>>>
```

**Example** (A key per test)

```ts
const alice = yield * Accounts.derive(Local, "transfers: alice")
```

## Models

### DeriveOptions

Since 0.0.1. Stability: unstable.

The options of `derive`.

```ts
type DeriveOptions<Name extends string = string> = Internal.DeriveOptions<Name>
```
