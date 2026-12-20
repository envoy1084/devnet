---
"devnet": patch
---

Name the missing layer when `Devnet.chain`, `Devnet.module` or `Devnet.tag` is used without it. Yielding one outside `Devnet.layer(D)` died with Effect's bare `Service not found: devnet/Chain/<id>/<chain>`; it now dies with a `DevnetError` whose new `NotProvided` reason says `Devnet.chain(Mainnet, "l1") of devnet "ens-mainnet" is not provided: provide Devnet.layer(Mainnet), or run the test in DevnetTest.layer(Mainnet)`.
