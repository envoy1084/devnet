---
"devnet": patch
---

`ChainClock.simulateAt` and `Chain.layerCurrent` accept a union of chain names, like `Devnet.chain`: they require each named chain's service.
