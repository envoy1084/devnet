---
"devnet": patch
---

Move one chain's time. `devnet.clock.advance(span, { chain })` and `warp(to, { chain })`, `ChainClock.advance(D, span, { chain })` and `ChainClock.warp(D, to, { chain })` move that chain alone, and every chain handle has a `clock` (`now`, `advance`, `warp`) for its own chain, in the Effect and Promise APIs. Moves of every chain still align them; a chain moved alone stays ahead until the next one.
