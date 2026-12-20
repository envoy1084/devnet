---
"devnet": patch
---

Add `Devnet.withChainIds` (and `withChainIds` from `devnet`): derives a declaration that runs some chains on other
chain ids, with the same chains, modules and options, such as `withChainIds(Local, { l1: 1 })` for an indexer that
only serves chain 1. The result has its own identifier (`id`, by default `local@l1-1`), so its Vitest slots, cached
layers and derived accounts are its own. The other chains keep the ids they resolved to.
