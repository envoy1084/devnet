---
"devnet": patch
---

With `Bundler.alto()` or `Bundler.rundler()`, an operation sent through a bundler client of your own (any client of `chain.aa.bundler.url` that is not devnet's) now lands when the client waits for its receipt, instead of waiting forever for a `flush` it cannot call. After `setBundling("manual")`, every client's operations wait for `flush` again until the devnet reverts, so a test can still hold operations on purpose. devnet's own clients are unchanged.
