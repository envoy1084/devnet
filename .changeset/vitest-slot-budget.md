---
"devnet": patch
---

The Vitest worker budget counts a slot as half a core plus a quarter per local chain and half per fork, down from one core plus a half and three quarters. Measured slots mostly wait on requests, so a two-chain declaration now gets 3 slots on a 4-core CI runner instead of 1, which ran a test suite in 14 s instead of 31 s. Pass `slots` or `budget` to keep the old count.
