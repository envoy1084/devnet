---
"devnet": patch
---

`Bundler.rundler()` now clears Rundler after a revert instead of restarting it (`onRevert: "clear"` is the default; `"restart"` is still available). `"clear"` used to time out once a reverted test had bundled: Rundler kept the signer's old nonce in memory, so its next bundle had a nonce gap and never mined. devnet now puts the nonce back after clearing. Without the restarts, a suite no longer runs out of local ports on macOS ("connect EADDRNOTAVAIL") when run twice in a row.
