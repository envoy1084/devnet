# devnet/promise/createDevnet

Starting a devnet behind Promises.

```ts
import { … } from "devnet"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### createDevnet

Since 0.0.1. Stability: unstable.

Starts a devnet and returns its handle once every chain and module is ready.

**Details**

Chains are members of the handle (`devnet.op`) and of `devnet.chains`, each with a real viem client. A startup
failure rejects from this call with a `DevnetError` and leaves no process running; aborting `signal` rejects with
`signal.reason`, the same way. `stop()` (or leaving an `await using` block) stops every process; SIGINT and SIGTERM
do too, then end the process, unless `handleSignals` is `false`. The Effect counterpart is `Devnet.layer` in
`devnet/effect`.

**Gotchas**

`signal` cancels startup only, not the devnet's lifetime: to stop on abort, call `devnet.stop()` from the signal's
`abort` listener.

```ts
declare function createDevnet<D extends Devnet.Devnet.Any>(
  devnet: D & NoRequirements<D>,
  options?: CreateDevnetOptions
): Promise<DevnetHandle<D>>
```

**Example** (A devnet for one test)

```ts
import { createDevnet, defineDevnet, ethereum } from "devnet"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
await devnet.l1.setBalance({ address: "0x…", value: 10n ** 18n })
```

## Models

### CreateDevnetOptions

Since 0.0.1. Stability: unstable.

The options of `createDevnet`.

```ts
interface CreateDevnetOptions extends OpenOptions {}
```

### DevnetHandle

Since 0.0.1. Stability: unstable.

The handle of a running devnet: its chains at the top level (`devnet.op`) and in `chains`, its accounts, logs,
manifest, status, `restart` and `stop`.

```ts
type DevnetHandle<D> = Surface.DevnetHandle<D>
```

### NoRequirements

Since 0.0.1. Stability: unstable.

Rejects, at the declaration, a devnet whose modules need services `createDevnet` cannot provide.

```ts
type NoRequirements<D> = [Exclude<Devnet.Requirements<D>, Provided>] extends [never] ? unknown
  : DevnetTypeError<
    "devnet: this devnet's modules need services createDevnet cannot provide; start it with Devnet.layer from devnet/effect"
  >
```
