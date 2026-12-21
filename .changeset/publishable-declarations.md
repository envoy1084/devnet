---
"devnet": patch
---

Publish declarations and modules from your own package. `Devnet.Devnet`, `Chain.Declaration`, `SetupModule.SetupModule`, `SetupModule.Factory`, `SetupModule.Ref`, `Module.Module` and `Module.Contribution` are now interfaces declared in their public modules, so the `.d.ts` that TypeScript emits for a declaration or a module factory imports `devnet/effect` instead of `devnet/effect/internal/*`, which devnet's exports close. `Chain.OpL1Contracts` is public. The `feeds` module's data keeps its name in emitted declarations instead of spelling out the aggregator ABI. The setup module guide shows how to name a module's data, so a published declaration does not repeat each contract's ABI.
