---
"devnet": patch
---

Resolve the `safe` and `finalized` block tags on a chain loaded from a state. anvil puts them 32 and 64 blocks behind the head, which a slim state does not keep, so they returned `null` and indexers waiting for them stalled. devnet now starts anvil with `slotsInAnEpoch: 0` (`Anvil.defaults.slotsInAnEpoch`), so both name the latest block; `anvil: { chain: { slotsInAnEpoch: 32 } }` restores anvil's depth.
