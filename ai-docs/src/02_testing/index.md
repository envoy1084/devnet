---
title: "Testing applications"
description: "Migrating a suite, using Vitest, Effect and Playwright, and debugging parallel runs."
---

Use the integration for your test runner to start a devnet for each worker. If you are moving an existing suite, keep the original assertions as you replace the setup.

To run the example below, copy the three files into a directory in your project and run `pnpm exec vitest run --config 02_plugin.ts` from that directory.
