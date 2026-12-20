---
"devnet": patch
---

`canonical` installs ERC-6492's UniversalSigValidator at `0x164af34fAF9879394370C7f09064127C043A35E9`, its address on
mainnet, Base and OP Mainnet, as `canonical.universalSigValidator`. Contracts that check signatures of accounts not
deployed yet, such as ENS's reverse registrars, call it there. The chain's viem `contracts.erc6492Verifier` points at
it, so `verifyHash` and `verifyMessage` use it. It is in the default `include`; the runtime code is mainnet's, and
its source and CC0-1.0 license are in `THIRD_PARTY_NOTICES.md`.
