---
"devnet": patch
---

Make `devnet capture` fail when a captured state does not start at the fork block's time. A copy whose clock differs from its source fails time-dependent checks (signatures, DNSSEC windows) that passed on the source. The run now compares the dumped state's block timestamp, counted back to the chain's first block, with the fork block's, names both and the `genesisTimestamp` to set, and keeps no layer for that capture. The capture's `source` data gains the fork block's `timestamp`. `Source.state` documents that `genesisTimestamp` does not apply to a chain started from a state.
