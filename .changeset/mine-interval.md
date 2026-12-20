---
"devnet": patch
---

Honor `interval` in `Chain.Handle.mine({ blocks, interval })` and the Promise `mine`. anvil stamped the blocks with the chain's `timestampInterval` and ignored the one given, so `mine({ blocks: 2, interval: 120 })` on an OP chain moved 4 seconds. The blocks are now `interval` seconds apart on every family, and the chain's own interval applies again afterwards. Without `interval`, blocks are the chain's `timestampInterval` apart, as before.
