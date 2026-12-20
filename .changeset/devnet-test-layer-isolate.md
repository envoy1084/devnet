---
"devnet": patch
---

Add `isolate: true` to `DevnetTest.layer`: each test of the block runs between a snapshot and a revert, with a funded
`DevnetTest.TestAccount` (`fund` sets the amount). It replaces a nested
`it.layer(DevnetTest.isolated(D), { buildPerTest: true })`. Without it, the block's tests share the devnet's state, as
before.
