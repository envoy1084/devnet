---
"devnet": patch
---

Starting a chain no longer fails now and then with `ReadinessFailed` (`config-out`): anvil can answer RPC before it writes its accounts file, and devnet now reads that file again until it is complete.
