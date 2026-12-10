---
"devnet": patch
---

With `Bundler.alto()`, `flush` now lands every queued user operation. Before, operations from one account on several nonce keys timed out with "no receipt … within 10 seconds of sendBundleNow", because Alto puts one operation per sender in a bundle. Two flushes at once, or a flush under `bundling: "auto"` after Alto already bundled, no longer fail with "no userOps in mempool", and a flush fails at once, naming the operation, when Alto drops one.
