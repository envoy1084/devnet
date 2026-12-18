# devnet/vitest/globalSetup

The global setup the devnet plugin adds to Vitest: it imports the declaration named in the plugin's options and
starts its slots before any worker runs.

```ts
import { … } from "devnet/vitest/globalSetup"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Hooks](#hooks)

## Hooks

### setup

Since 0.0.1. Stability: unstable.

Vitest's global setup hook: starts the slots and returns their teardown.

```ts
declare function setup(project: TestProject): Promise<() => Promise<void>>
```
