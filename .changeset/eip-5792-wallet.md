---
"devnet": patch
---

Add `chain.wallet(account, options)` to both chain handles, and `createDevnetWallet` to `devnet/viem`: an EIP-1193
wallet that serves EIP-5792 (`wallet_sendCalls`, `wallet_getCallsStatus`, `wallet_getCapabilities`,
`wallet_showCallsStatus`), which anvil does not. viem's `sendCalls` and `waitForCallsStatus` run against it
unchanged. `atomic` runs each bundle inside an `evm_snapshot` and reverts it when a call fails, `paymaster` reports
`paymasterService`, `chainId` changes the reported chain, and `rejectAfter` rejects every send after the n-th.

The Playwright wallet takes the same `atomic` and `paymaster` options. Its bundles now stop at the first failing
call and report status 600, 500 or 400 instead of rejecting `wallet_sendCalls`, and it answers
`wallet_showCallsStatus`.
