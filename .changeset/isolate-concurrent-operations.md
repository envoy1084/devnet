---
"devnet": patch
---

Fix duplicate bundles during concurrent flushes, enforce paymaster quotas across parallel requests and let
`bundleOnReceipt` pick up an operation again after a revert.

Keep snapshots local to the running devnet and release paused participants on failure. Fix concurrent clock
advances and impersonations, stale ERC-20 layouts, Playwright teardown after reset, and relayer state leaking
across tests. Dropped messages cannot be delivered and delivered messages cannot be dropped.
