---
"devnet": patch
---

`Devnet.chain(Local, name)` with a union of chain names (`"l1" | "op"`) now requires each named chain's service, so `Devnet.layer(Local)` provides it. It used to require a service no layer provided. The handle's `client` has the actions every named chain shares, so `client.extend(…)` works on it.
