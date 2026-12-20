---
"devnet": patch
---

Add `cache: { kind: "full" }` to `Devnet.make` and `defineDevnet`: each setup module layer keeps every block,
transaction and receipt, so on a chain started from the cache `eth_getLogs` from block 0 returns the setup's events
and indexers see its history. Isolated copies start from a full baseline too. The default (`"accounts"`) keeps the
slim layers and their keys.
