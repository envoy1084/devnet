---
"devnet": patch
---

`withChainIds` (and `Devnet.withChainIds`) takes a `cache` option that replaces the source declaration's, so a copy on chain id 1 can keep full block history: `withChainIds(Mainnet, { l1: 1 }, { id: "indexed", cache: { kind: "full" } })`. The other options are kept.
