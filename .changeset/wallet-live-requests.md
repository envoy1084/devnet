---
"devnet": patch
---

`chain.wallet(...).requests` (and `createDevnetWallet`'s) is now a live read-only array, so `const { requests } = l1.wallet(account)` taken before a send shows the requests made after it. It was a copy taken when read.
