---
"devnet": patch
---

The dev bundler and the `aa` paymaster read an EIP-7702 operation's `eip7702Auth` with any supported viem. With viem older than 2.58.10 they dropped it, so the first operation of a delegated EOA failed with `AA20 account not deployed`.
