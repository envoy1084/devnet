---
"devnet": patch
---

Setup and `send` now work on chains with L2-like fees, such as `evm: { baseFee: Units.Wei(1_000_000n) }` or `evm: { disableMinPriorityFee: true }`. anvil fills a transaction's tip with a fixed 1 gwei but its fee cap with its gas price, so the `aa` module's setup failed with viem's `TipAboveFeeCapError`. A transaction sent without fees now tips the node's own tip (its gas price over the pending base fee) and caps its fee at twice the pending base fee plus that tip. Fees you pass are kept.
