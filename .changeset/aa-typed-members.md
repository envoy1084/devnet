---
"devnet": patch
---

Type `aa.bundler` and `aa.paymaster` from the `aa` options. With the default bundler and paymaster (or any bundler declaration and paymaster options) they are no longer `| undefined`, so `l1.aa.bundler!` loses its `!`; `bundler: "none"` and `paymaster: false` type them `undefined`. `AaContribution` takes two new type parameters for this, defaulting to the previous wide types, and `BundlerOf` and `PaymasterOf` derive them from the options.
