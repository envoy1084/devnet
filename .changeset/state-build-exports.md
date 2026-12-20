---
"devnet": patch
---

`devnet state build` takes several declarations in one run (`--export Mainnet,Sepolia`), built in order into one
cache directory. `--force` deletes the directory once, before the first, so every export's layers stay. The new
`--determinism` builds every layer twice in fresh directories and fails when a file differs.
