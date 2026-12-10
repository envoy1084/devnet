---
"devnet": patch
---

A Rundler that just started or restarted no longer refuses `eth_sendUserOperation` with "should get priority fee": devnet now waits until Rundler can price an operation before using it. With `onRevert: "restart"`, each restart opens about 35 connections to the chain instead of about 130, so far fewer local ports stay in TIME_WAIT. A revert that goes back further than Rundler's block history now restarts Rundler even when no test used it, because its pool would otherwise stop following the chain.
