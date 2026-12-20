---
"devnet": patch
---

Type `aa.bundler` and `aa.paymaster` from the `aa` options. With the default bundler and paymaster (or any bundler declaration and paymaster options) they are no longer `| undefined`, so `l1.aa.bundler!` loses its `!`; `bundler: "none"` and `paymaster: false` type them `undefined`. `AaContribution` and `AaOptions` take the options as new type parameters, defaulting to the previous wide types.
