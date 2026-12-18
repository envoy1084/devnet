# Diagnose the first divergence

Keep the failed run's command, test name, worker count and shuffle seed. Compare it with one
passing run before editing the code. A pass on retry alone cannot verify a fix.

## Find the evidence

- **Startup** — Run `pnpm exec devnet doctor --config devnet.config.ts` with the project's actual
  path. Read the first failing check or the child process's last output. See
  [machine checks and stale processes](https://github.com/envoy1084/devnet/blob/main/docs/guides/command-line/check-your-machine.md). After an interrupted
  run, inspect `pnpm exec devnet sweep --dry-run` before cleaning up.
- **Vitest** — Read the `devnet` annotation. For a hook failure or timeout, open the report path
  Vitest prints. Failed runs retain slot logs under `.devnet/vitest/` by default.
- **Playwright** — Open the full `devnet` attachment in the HTML report. Compare wallet requests,
  app RPC reads and the failing UI step. Global setup keeps slot logs under `.devnet/playwright/`
  by default.

Trace the failed assertion back to the last write, its chain, signer, receipt and any decoded
revert. Redact keys, authenticated URLs and headers before sharing diagnostics.

## Pick the next experiment

| Symptom                                           | What to check                                                                                                                                                                                                                           |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A 0.25 ETH deposit reads 0.5 ETH with two workers | Compare the RPC endpoints and recipient in both workers. Two writes on one chain suggest shared state. Two writes from one browser suggest duplicate submission. A correct chain balance with a wrong UI points to the app's read path. |
| Passes alone, fails shuffled                      | Replay `pnpm exec vitest run --sequence.shuffle --sequence.seed <seed>`. Look for missing setup, unawaited writes, disabled isolation and cached clients or signers outside the fixture.                                                |
| Nonce conflict or `test.concurrent` rejection     | Use the test's `account`. Run files on separate slots. A single worker can help diagnose contention but does not prove a fix.                                                                                                           |
| Manifest mismatch or worker has no slot           | Check the declaration path, named export and project root in [runner setup](runners.md). Check Vitest's slot budget or Playwright's `instances` against the real worker count.                                                          |
| The browser connects but reads stale balances     | Compare wallet chain ID with the app's public client. Check for an old dev server or a hard-coded RPC. A backend cannot use browser-only `devnet.invalid` routes.                                                                       |
| A receipt never arrives                           | Identify the hash. For a user operation inspect the [bundler mode](accounts.md) and sponsorship. For a confirmed source transaction inspect the [relayer queue](relays.md) and destination receipt.                                     |
| Failure only at a deadline                        | Compare the latest block timestamp, browser clock and any external service using wall time. Advance the clock that owns the deadline.                                                                                                   |

After the fix, run the same seed and concurrency first, then a fresh shuffle or repeat. Check that
the failing assertion still runs and the expected tests were collected. If reproduction is
intermittent, report the exact number of failing and passing runs.

See [parallel testing](https://github.com/envoy1084/devnet/blob/main/docs/guides/testing/keep-parallel-tests-reliable.md), [error types](https://github.com/envoy1084/devnet/blob/main/docs/concepts/errors.md)
and [troubleshooting by symptom](https://github.com/envoy1084/devnet/blob/main/docs/troubleshooting.md).
