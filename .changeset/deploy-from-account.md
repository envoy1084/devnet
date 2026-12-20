---
"devnet": patch
---

Add `account` to a setup module's `ctx.deploy` with `salt: "none"`: the CREATE is sent from that key, so a constructor
that stores `msg.sender` sees it, and the contract is recorded as a module contract like any other deploy.
