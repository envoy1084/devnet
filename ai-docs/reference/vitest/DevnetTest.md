# devnet/vitest/DevnetTest

Devnet layers for `@effect/vitest`: a worker attaches to its slot (or starts a devnet of its own), each test can
run isolated with an account of its own, and failing tests carry the devnet report.

**Example** (A test file)

```ts
import { DevnetTest } from "devnet/vitest/effect"

DevnetTest.layer(Local, { isolate: true })("vault", (it) => {
  it.effect("deposits", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")
      const account = yield* DevnetTest.TestAccount
      yield* l1.send({ account, to: vault, value: 1n })
    }))
})
```

```ts
import { … } from "devnet/vitest/DevnetTest"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Combinators](#combinators) · [Layers](#layers) · [Models](#models) · [Services](#services)

## Combinators

### annotateOnFailure

Since 0.0.1. Stability: unstable.

Attaches the devnet report (decoded revert, trace, slot logs, RPC calls) to the test when `self` fails.

**Details**

A test Vitest aborts (a timeout, a cancelled run) is interrupted, and Vitest takes no annotation for it by then: its report goes to a file
under the reports folder (`<logsDir>/reports`), and the path is printed to stderr. Other interruptions get no
report.

```ts
declare function annotateOnFailure<const D extends Devnet.Devnet.Any>(
  config: D,
  context: AnnotationTarget
): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R | Devnet.Services<D>>
```

## Layers

### attach

Since 0.0.1. Stability: unstable.

The worker's devnet: its slot's devnet when devnet's global setup runs (attached, nothing starts), otherwise a
devnet started in the worker.

**Details**

On a slot, `Snapshot.take`, `revert` and `reset` (and a chain handle's `snapshot` and `revert`) are done by the main
process, which owns the slot, so they cover every participant there (bundler mempools, paymaster policies, modules).
With the plugin's `attach` (a devnet `devnet up` runs), the worker snapshots the chains itself: what that
process's modules keep in memory is not reverted.

```ts
declare function attach<const D extends Devnet.Devnet.Any>(
  config: D
): Layer.Layer<Devnet.Services<D>, DevnetError.DevnetError>
```

### file

Since 0.0.1. Stability: unstable.

A devnet of the file's own: started from the slot's baseline when devnet's global setup runs, otherwise from
scratch. Use it for a file that moves time far ahead or otherwise disturbs a shared devnet.

```ts
declare function file<const D extends Devnet.Devnet.Any>(
  config: D
): Layer.Layer<Devnet.Services<D>, DevnetError.DevnetError>
```

### isolated

Since 0.0.1. Stability: unstable.

One test's isolation, for `it.layer(DevnetTest.isolated(config), { buildPerTest: true })`: a snapshot of every chain
and participant before the test and a revert after it, with `TestAccount` funded in between. Two tests at once on
one devnet fail with `Unsupported`. `DevnetTest.layer(config, { isolate: true })` applies it to every test of a
block. With the plugin's `isolation: "none"`, nothing is reverted: each test still
gets a funded `TestAccount` of its own.

```ts
declare function isolated<const D extends Devnet.Devnet.Any>(
  config: D,
  options?: { readonly fund?: { readonly native?: bigint | undefined; readonly feeToken?: bigint | undefined } }
): Layer.Layer<TestAccount, DevnetError.DevnetError, Devnet.Services<D>>
```

### layer

Since 0.0.1. Stability: unstable.

`@effect/vitest`'s `layer` over `attach(config)`: the block's tests get the devnet's services, and failing
`it.effect` tests (in nested `it.layer` blocks too) carry the devnet report.

**Details**

By default the block's tests share the devnet's state: what one test writes, the next one sees. With
`isolate: true`, each test runs between a snapshot and a revert, with a `TestAccount` of its own, as under
`it.layer(DevnetTest.isolated(config, { fund }), { buildPerTest: true })`. Isolation costs about 10 ms a test.

`excludeTestServices` is `true` by default: under `TestClock`, waits on the nodes would never end. Chain time is
the devnet's own (`ChainClock`), not `TestClock`.

```ts
declare function layer<const D extends Devnet.Devnet.Any>(
  config: D,
  options: LayerOptions & { readonly isolate: true }
): Block<Devnet.Services<D> | TestAccount>
```

**Example** (Isolating each test)

```ts
DevnetTest.layer(Local, { isolate: true })("vault", (it) => {
  it.effect("deposits", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")
      const account = yield* DevnetTest.TestAccount
      yield* l1.send({ account, to: vault, value: 1n })
    }))
})
```

## Models

### AnnotationTarget

Since 0.0.1. Stability: unstable.

What `annotateOnFailure` needs of Vitest's test context: the running test, its `annotate`, and its `signal`, which
Vitest aborts when the test times out.

```ts
interface AnnotationTarget {
  readonly task: {
    readonly id: string
    readonly name?: string | undefined
    readonly fullName?: string | undefined
    readonly file?: { readonly name: string } | undefined
  }
  readonly signal?: AbortSignal | undefined
  readonly annotate: (message: string, type?: string) => Promise<unknown>
}
```

### Block

Since 0.0.5. Stability: unstable.

A block `DevnetTest.layer` returns, with or without a name.

```ts
interface Block<R> {
  (f: (it: Vitest.MethodsNonLive<R>) => void): void
  (name: string, f: (it: Vitest.MethodsNonLive<R>) => void): void
}
```

### LayerOptions

Since 0.0.5. Stability: unstable.

The options of `DevnetTest.layer`: `@effect/vitest`'s layer options, when failing tests get the devnet report, and
whether each test runs isolated.

```ts
interface LayerOptions {
  readonly timeout?: Duration.Input | undefined
  readonly memoMap?: Layer.MemoMap | undefined
  readonly excludeTestServices?: boolean | undefined
  readonly attachments?: "on-failure" | "never" | undefined
  readonly isolate?: boolean | undefined
  readonly fund?: { readonly native?: bigint | undefined; readonly feeToken?: bigint | undefined } | undefined
}
```

**Members**

- `isolate`: `true` runs each test under `DevnetTest.isolated`: a snapshot before it, a revert after it and a funded
  `TestAccount`. `false` (default) shares the devnet's state between the block's tests.
- `fund`: How each test's `TestAccount` is funded, with `isolate: true`.

## Services

### TestAccount

Since 0.0.1. Stability: unstable.

The account of the current test: a fresh key funded on every chain, reverted with the test.

```ts
class TestAccount extends Context.Service<TestAccount, PrivateKeyAccount>()("devnet/vitest/TestAccount") {}
```
