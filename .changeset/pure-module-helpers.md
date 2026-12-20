---
"devnet": patch
---

A setup module helper that returns a plain value, such as a selector (`fixtures.where(tags)`, `tokens.units`), now
returns that value on the Effect handle too, instead of an effect: the same shape as on the Promise handle and in
the module's own code. Helpers returning Promises still become effects, and every helper runs when it is called.
