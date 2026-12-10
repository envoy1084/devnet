---
"devnet": patch
---

Add the devnet option `genesisTimestamp`. `defineDevnet({ genesisTimestamp: "now", chains })` (or `Devnet.make(id, { genesisTimestamp: "now" })`) starts every fresh chain at the wall clock when the devnet starts, for code that compares times with the wall clock. Time then moves with blocks as before, and setup modules of such a devnet are never cached. A number of seconds pins every fresh chain to that time instead. The default stays 2026-01-01T00:00:00Z.
