---
"devnet": patch
---

With `Bundler.alto()`, user operations no longer stall after a test reverted the chain. Alto stopped confirming its bundles until the chain grew past its old height, so after three bundles `sendUserOperation` and `flush` waited for a free executor and timed out, often in tests that send many operations.
