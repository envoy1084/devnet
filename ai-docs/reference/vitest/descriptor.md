# devnet/vitest/descriptor

The descriptor the Vitest plugin's global setup provides to workers. It lives with the framework-neutral test
host (`src/internal/testing`), which the Playwright integration shares; this path keeps its old import.

```ts
import { … } from "devnet/vitest/descriptor"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Models](#models)

## Models

### Descriptor

Since 0.0.1. Stability: unstable.

The descriptor workers receive: the control endpoint and one manifest and log file per slot.

```ts
const Descriptor = Schema.Struct({
  version: Schema.Literal(1),
  /** A random id per run: part of per-test account labels and log paths. */
  session: Schema.String,
  fingerprint: Schema.String,
  control: Schema.Struct({ url: Schema.String, token: Schema.String }),
  /** Where workers write reports of failures outside a test's body. */
  reportsDir: Schema.String,
  /** Slot `i` serves the worker whose `VITEST_POOL_ID` is `i + 1`. */
  slots: Schema.Array(Schema.Struct({
    poolId: Schema.Number,
    manifest: Devnet.Manifest,
    /** Every log line of the slot's processes, prefixed with its chain and source. */
    logFile: Schema.String
  }))
})
```
