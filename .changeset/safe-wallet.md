---
"devnet": patch
---

Add Safe support without ERC-4337. The new `devnet/modules/safe` module, `safe({ chains, versions: ["1.4.1", "1.3.0"] })`, deploys each version's singleton, L2 singleton, proxy factory, MultiSend, MultiSendCallOnly, compatibility fallback handler, SignMessageLib and CreateCall at their canonical addresses, typed under `chain.safe[version]`. It is a module of its own so that only programs that import it type-check the Safe ABIs. `chain.safeWallet({ owners, threshold, autoExecute })` deploys a Safe and serves a wallet that acts as Safe{Wallet} over WalletConnect: `eth_sendTransaction` and `wallet_sendCalls` answer with a `safeTxHash`, owners `confirm`, and proposals `execute` through `execTransaction`. `createSafeWallet` in `devnet/viem` builds the same wallet over any viem client.
