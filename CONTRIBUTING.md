# Contributing

## Prerequisites

- Node 26 (`.node-version`) and pnpm 12 (`packageManager`; `corepack enable` installs it).
- anvil 1.10.0 for the test suite: `pnpm install-anvil` downloads the pinned release into
  `.devnet/bin` and checks its sha256. Add that folder to your `PATH`, or use `foundryup --install v1.10.0`.

## Setup

```sh
pnpm install
pnpm install-anvil
```

`pnpm install` installs the git hooks (lefthook) and patches TypeScript and oxlint with the Effect
language service.

## Structure

See [AGENTS.md](./AGENTS.md) for the workspace map, conventions and the checks to run for each kind
of change. Tool configuration lives in `.config/`.

## Checks

The hooks format and lint staged files on commit, check the commit message, and run lint, type
check and tests on push. CI additionally runs the type tests, doctests, the build, the published
type check and `pack-check` on Linux and macOS with Node 22 and 26.

## Commits and pull requests

Use Conventional Commits with kebab-case scopes (`feat(anvil): add fork retries`). The PR title
becomes the squash commit and is checked by the `PR title` workflow.

## Changesets and releases

Every pull request that changes `devnet` for its users adds a changeset (`pnpm exec changeset`).
Merging to `main` lets the release workflow open a "version packages" pull request; merging that
publishes to npm with trusted publishing and provenance, then verifies the published versions.

## License

By contributing you agree that your contributions are licensed under the
[Apache-2.0 license](./LICENSE).
