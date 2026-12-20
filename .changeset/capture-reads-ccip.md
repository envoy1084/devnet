---
"devnet": patch
---

`capture` takes a read script, `reads: ({ client, transport, ccipRead }) => …`, run once against the fork: every
`eth_call` it sends becomes a sample, so the copy holds every slot your own code reads and each call is verified on
the copy. `samples` is now optional. With `ccipRead: true` the script's CCIP-Read gateway answers are stored with the
capture (`l1.capture.gateways`) and the chain's clients answer those lookups themselves; `l1.capture.ccipRead` is
viem's `ccipRead` option for a client of your own. The devnet chain client now has a `ccipRead` object of its own,
which changes nothing until a module installs answers.
