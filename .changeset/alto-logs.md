---
"devnet": patch
---

Alto's log lines are now part of the devnet's logs (source `alto-0.7` and so on, under the chain), so a Vitest slot's log and a failing test's devnet report show them. The report now keeps the last 200 lines of each process, so anvil's request lines no longer push a bundler's out.
