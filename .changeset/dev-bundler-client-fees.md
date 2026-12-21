---
"devnet": patch
---

The `aa` module's `bundler.client()` on the dev bundler now prices operations at the bundler's own quote (`pimlico_getUserOperationGasPrice`), not at twice the node's fee estimate. anvil's estimate always tips 1 gwei, so on a chain with L2-like fees an operation paid about 2 gwei per gas instead of the chain's fees.
