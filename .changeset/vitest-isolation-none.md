---
"devnet": patch
---

`DevnetTest.isolated` now follows the Vitest plugin's `isolation: "none"`, as `devnetTest` already did: it no longer snapshots and reverts the devnet around each test. Each test still gets its own funded `TestAccount`.
