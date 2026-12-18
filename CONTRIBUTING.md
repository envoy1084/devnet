# Contributing to devnet

Thanks for helping improve devnet. Bug fixes, features, tests and documentation are all welcome.

## Prerequisites

- Node.js 26 (pinned in `.node-version`; packages support Node.js 22.19 and later)
- pnpm 12 (pinned in `package.json`)
- anvil 1.10.1 for the tests: `foundryup --install v1.10.1`

## Setup

```sh
pnpm install
```

`pnpm install` installs the Git hooks (lefthook) and patches TypeScript 7 with the
[Effect language service](https://github.com/Effect-TS/tsgo), so type checking reports Effect
diagnostics. In VS Code, install the recommended extensions (dprint, Oxc, Vitest and TypeScript
Native Preview).

## Repository structure

```text
packages/devnet/ devnet: Local blockchain environments for viem: chains, account abstraction and Tempo, built on Effect.
packages/       Publishable packages
apps/           Runnable applications (private)
scripts/        Repository scripts
scratchpad/     Ad hoc probes (ignored by git)
.changeset/     Pending release notes
```

Keep changes within the package that owns the behaviour.

## Checks

Run everything CI runs before opening a pull request:

```sh
pnpm check
```

| Command               | What it does                                                     |
| --------------------- | ---------------------------------------------------------------- |
| `pnpm format`         | Format with dprint                                               |
| `pnpm lint:fix`       | Apply oxlint's automatic fixes                                   |
| `pnpm typecheck`      | Type-check with the Effect language service                      |
| `pnpm test`           | Run the tests once (`pnpm test:watch` to watch)                  |
| `pnpm build`          | Build every package                                              |
| `pnpm test:types`     | Run the type tests                                               |
| `pnpm test:docs`      | Run the examples in the TSDoc                                    |
| `pnpm ai-docgen`      | Generate `LLMS.md` from the [guide sources](./ai-docs/README.md) |
| `pnpm docs:reference` | Generate the API reference from TSDoc                            |
| `pnpm docs:snippets`  | Type-check examples in the guides and package README             |
| `pnpm docs:check`     | Check the TSDoc                                                  |
| `pnpm codegen`        | Regenerate the barrel exports in `index.ts`                      |
| `pnpm pack:check`     | Check the packed packages with publint and attw                  |

The Git hooks format and lint staged files on commit, check the commit message, and run formatting,
lint, type checks and the core tests before a push.

CI runs the same checks on pull requests, main and the merge queue. The core and dev bundler
projects run on separate runners. The CLI and Vitest integration projects each run one file at a
time on their own runner. `pnpm test` and `pnpm test:processes` still run both projects in
their respective suites. Only main saves the dependency cache and Vitest timings. A failed
Foundry install gets two more attempts. A failed test fails the job.

The weekly CI budget checks the last five successful pushes to main, excluding reruns. It fails
if the median exceeds 60 seconds or the 95th percentile exceeds 120 seconds. To check a saved
GitHub Actions workflow runs response locally, run `node scripts/bin.ts ci-budget runs.json`.

## Tests

Each package keeps its tests in `test/`, written with `@effect/vitest`. Packages export their
source during development, so tests need no build.

### Stress gate

`pnpm stress` runs the Vitest fixture suite in `packages/devnet/test/fixtures/vitest/stress` twice
at once with `--repeats 20 --sequence.shuffle` and fails on any failure (CI runs it too). Timings
are reported, never asserted. A failure there is a bug to fix, never a retry.

### eth-infinitism's bundler-spec-tests

`node scripts/bin.ts bundler-spec run` runs the pinned suite against the dev bundler in `full`
mode on anvil, as the `bundler-spec` CI job does. It needs [uv](https://docs.astral.sh/uv/) (it
provides Python 3.10 and the suite's locked packages), npm and anvil 1.10.1. The first run checks
out the suite into `tmp/bundler-spec/`, builds its environment and downloads solc (checked against
its published SHA-256); later runs reuse them and take under a minute. `--select <expr>` runs only
the tests a pytest `-k` expression selects.

Known outcomes live in `packages/devnet/test/bundler-spec/expectations.json`: `skip` for tests that
cannot run on anvil, `xfail` (strict) for known gaps, each with a reason. A failure, an xfail that
passes, or an entry that matches no test fails the run.

### Preset fork smoke tests

`packages/devnet/test/effect/presets.test.ts` can fork each live chain of `Family.presets`
and check its chain id. These tests need an RPC endpoint per preset and are skipped without
one. Set `DEVNET_FORK_RPC_<PRESET>` to opt in, for example:

```sh
DEVNET_FORK_RPC_ARBITRUM=https://… pnpm vitest run packages/devnet/test/effect/presets.test.ts
```

The names are the preset keys in upper case (`UNICHAIN`, `INK`, `WORLDCHAIN`, `MANTLE`, `LINEA`,
`SCROLL`, `BNB`, `POLYGON`, `AVALANCHE`, `ARBITRUM`). Check a preset's pin against the URL in its
`source` when you change it.

### Mainnet capture test

`packages/devnet/test/modules/capture.mainnet.test.ts` captures a contract read from Ethereum
mainnet at a pinned block. It is skipped unless `DEVNET_TEST_ETH_RPC` names an endpoint that serves
that block's state (an archive node):

```sh
DEVNET_TEST_ETH_RPC=https://… pnpm vitest run packages/devnet/test/modules/capture.mainnet.test.ts
```

## Commits and pull requests

Use [Conventional Commits](https://www.conventionalcommits.org) with an optional kebab-case scope:

```text
feat(core): add retries to the client
fix(web): keep the search query on reload
docs: explain the release workflow
```

Pull requests are squash-merged, so the PR title becomes the commit and must follow the same format
(checked by the `PR title` workflow). Keep each pull request to one change and fill in the template.

## Changesets

Add a changeset for every change a consumer of a published package can observe:

```sh
pnpm changeset
```

Pick the packages and the bump (`patch` for fixes, `minor` for features, `major` for breaking
changes; before 1.0.0 breaking changes are `minor`) and write one sentence for the changelog. Tests,
docs, tooling and private packages need no changeset.

## Releases

Maintainers release from `main` by dispatching the `Release` workflow:

1. With pending changesets, it opens (or updates) the `chore(release): version packages` PR.
2. Merging that PR and dispatching again checks the repository, packs the packages, verifies the
   tarballs (`pnpm release:check`: publint, attw, a clean install that imports every entry point
   and runs every bin), and publishes those exact tarballs with npm provenance, then tags and
   creates GitHub releases.
3. Once npm serves the versions, dispatch `Release smoke` with the IDs from the release summary: it
   compares the published packages and their provenance with the verified tarballs.

The workflow defaults to a dry run, which versions and verifies inside the runner and publishes
nothing.

### First release of a package

npm trusted publishing (OIDC, no npm token) can only be configured for a package that exists:

1. Publish a placeholder once, by hand, under a separate tag so `latest` stays free:
   `npm publish --access public --tag bootstrap` from a folder containing only a `package.json`
   with the package's `name`, `"version": "0.0.0"`, `license` and `repository`.
2. On npmjs.com, add a trusted publisher to the package: GitHub Actions, this repository, workflow
   `release.yml`, no environment. Allow `npm publish`; leave `npm dist-tag` unchecked.
3. In the repository settings, allow GitHub Actions to create pull requests (Actions → General).

## License

By contributing, you agree that your contributions are licensed under the
[Apache License 2.0](./LICENSE).
