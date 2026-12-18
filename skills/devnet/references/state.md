# Rebuild the right baseline

For each setup step, identify the state later tests depend on and who owns it. A snapshot of the
chain cannot restore a database row, an indexer's cursor or a process-global viem client.

## Match the chain

- For fresh local state, preserve chain IDs that the app uses in signatures, address registries or
  wallet configuration. See [chain options](https://github.com/envoy1084/devnet/blob/main/docs/guides/chains-and-state/declare-chains.md),
  [OP Stack and Base](https://github.com/envoy1084/devnet/blob/main/docs/guides/chains-and-state/use-op-stack-and-presets.md) and
  [Tempo and fee tokens](https://github.com/envoy1084/devnet/blob/main/docs/guides/chains-and-state/use-tempo.md). For message delivery add a
  [route](relays.md).
- When behavior depends on deployed code or historical storage, [fork a fixed block](https://github.com/envoy1084/devnet/blob/main/docs/guides/chains-and-state/fork-a-live-chain.md).
  Import `fork` from `devnet` and use `ethereum({ source: fork({ url, blockNumber }) })` with a
  bigint block number. Read the URL from the project's secret provider or environment. Check the
  provider can serve that block. A moving head changes the baseline and disables setup caching.
- For a smaller offline fixture, consider [capturing contract state](https://github.com/envoy1084/devnet/blob/main/docs/guides/tokens-and-funding/capture-real-contract-state.md).
  Check that the capture covers what the calls actually read.

## Preserve the work inside a fixture

Suppose `loadFixture(deployVault)` compiles a token, deploys a vault and approves a spender. Keep
the build step. Move the shared deployment into the baseline. Grant each test's own signer the
allowance it needs. Verify both the happy path and the missing-approval case.

| Need                                                  | Use                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| One test needs a new instance                         | [Load a Foundry or Hardhat artifact](https://github.com/envoy1084/devnet/blob/main/docs/guides/contracts/deploy-contracts-from-artifacts.md) with `loadFoundryArtifact` or `loadHardhatArtifact` from `devnet/artifacts`. Pass it to `l1.deploy({ artifact, args })`. Keep constructor arguments, library links and the intended deployer. |
| Every test needs the same contracts                   | [Write a setup module](https://github.com/envoy1084/devnet/blob/main/docs/guides/modules/write-a-setup-module.md) and expose typed helpers from serializable setup data. See the [custom module example](https://github.com/envoy1084/devnet/tree/main/examples/custom-module).                                                            |
| Local tokens, price feeds or infrastructure contracts | Check the built-in [token and feed modules](https://github.com/envoy1084/devnet/blob/main/docs/guides/tokens-and-funding/add-tokens-and-price-feeds.md) and [canonical contracts](https://github.com/envoy1084/devnet/blob/main/docs/guides/tokens-and-funding/use-canonical-contracts.md) before maintaining deploy scripts.              |
| A second actor or a balance precondition              | Use `await devnet.accounts.derive("buyer")`, `l1.setBalance` for ETH or `l1.fund` for tokens. See [funding and allowances](https://github.com/envoy1084/devnet/blob/main/docs/guides/tokens-and-funding/fund-accounts-and-tokens.md). Keep a real transfer if the app consumes its event.                                                  |
| A service that must reset with the chains             | Check the [process module lifecycle](https://github.com/envoy1084/devnet/blob/main/docs/guides/modules/write-a-process-module.md) or [Docker setup](https://github.com/envoy1084/devnet/blob/main/docs/guides/docker/run-chains-and-services-in-docker.md). Define how to reset its own state.                                             |

For an existing holder on a fork, scope `await using holder = await l1.impersonate({ address })`
to the action that needs it. [Impersonation](https://github.com/envoy1084/devnet/blob/main/docs/reference/viem/actions/impersonation.md)
lets Anvil send a transaction from that address. Use a real signer for tests that need a signature.

## Test time and outcomes

Read `await devnet.clock.now()` for chain time. `await devnet.clock.advance("1 day")` mines on
every chain at a shared timestamp. For exact boundary tests, use `warp` and account for the block
mined by the next write. An off-chain timer or indexer can still lag. See
[move chain time](https://github.com/envoy1084/devnet/blob/main/docs/guides/chains-and-state/move-chain-time.md).

Check the state change or event the caller relies on. Use `revertWith` from `devnet/assert` for
an expected revert so an unrelated transport error cannot satisfy the test. See
[assertions](https://github.com/envoy1084/devnet/blob/main/docs/guides/contracts/assert-on-chain-results.md) and
[decoded traces](https://github.com/envoy1084/devnet/blob/main/docs/guides/contracts/debug-reverts-and-traces.md).

## Cache only a reproducible baseline

If CI already uses a [setup cache](https://github.com/envoy1084/devnet/blob/main/docs/guides/modules/cache-module-state.md), rebuild it deliberately
with `pnpm exec devnet state build`. Run `pnpm exec devnet state build --check` to detect stale
inputs. Follow the [CI guide](https://github.com/envoy1084/devnet/blob/main/docs/guides/command-line/check-and-build-state-in-ci.md) for frozen caches
and the files to keep. Never commit private RPC credentials or run logs.
