---
title: "Account abstraction"
description: "Use the dev bundler for integration tests. Check sponsorship and ERC-7562 validation, or compare Alto and Rundler."
---

Use the **dev bundler** for local development and CI. The `aa` module starts it in the same process as devnet.
A snapshot includes the bundler's queue and receipts, so you can revert a test and submit the same operation again
without restarting a service.

The default mode checks validation through the EntryPoint. Use
[full validation](./03_validate-user-operations-with-erc-7562/index.md) to exercise ERC-7562 rules.
Run [Alto or Rundler](./04_use-alto-or-rundler/index.md) when you need to reproduce a decision made by
that particular bundler.
