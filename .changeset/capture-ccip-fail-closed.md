---
"devnet": patch
---

`capture`'s CCIP-Read replay now fails closed. Recorded answers are keyed by gateway URL, sender and calldata, and a lookup with no recorded answer fails with a `DevnetError` whose new reason `GatewayUnrecorded` names its URLs, sender and calldata, before any request leaves the process. It used to reach the network. `ccipRead: { network: true }` restores that, and `ccipRead: { anySender: [url] }` matches a gateway that answers by calldata alone, such as a DNSSEC oracle, whatever contract asks. `l1.capture.ccipRead` applies the same rules to a client of your own, and `chain.use` now fails with a `DevnetError` found in a viem error's cause chain instead of wrapping it.
