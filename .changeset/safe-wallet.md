---
"devnet": patch
---

Add Safe support without ERC-4337. `canonical({ chains, safe: ["1.4.1", "1.3.0"] })` deploys each version's singleton, L2 singleton, proxy factory, MultiSend, MultiSendCallOnly, compatibility fallback handler, SignMessageLib and CreateCall at their canonical addresses, typed under `canonical.safe[version]`. `chain.safeWallet({ owners, threshold, autoExecute })` deploys a Safe and serves a wallet that acts as Safe{Wallet} over WalletConnect: `eth_sendTransaction` and `wallet_sendCalls` answer with a `safeTxHash`, owners `confirm`, and proposals `execute` through `execTransaction`. `createSafeWallet` in `devnet/viem` builds the same wallet over any viem client.
