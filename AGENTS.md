# devnet repository guide

devnet is a pnpm workspace written in TypeScript 7 with Effect v4. It follows the layout and
conventions of the Effect repository itself. Read this file before changing anything, then load the
skills listed under [Skills](#skills) that match the task.

## Workspace map

- `packages/devnet`: the published `devnet` package. Promise API at `src/index.ts`, Effect modules
  in `src/effect/` (barrel `src/effect/index.ts`), private code in `src/**/internal/`.
- `tools/codegen`: barrel codegen vendored from `@effect/utils` (see its `NOTICE`).
- `tools/oxc`: Effect oxlint rules vendored from `@effect/oxc` (see its `NOTICE`).
- `scripts/`: repository scripts, written as TypeScript in pure Effect and run with `node`.
- `.config/`: TypeScript, dprint, oxlint, Vitest, tstyche, commitlint, knip and lefthook config.
- `research/`, `scratchpad/`: local working files, never committed.

## Commands

| Command                                                  | Use                                                                                          |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `pnpm lint` / `pnpm lint-fix`                            | oxlint and dprint                                                                            |
| `pnpm check`                                             | type-check with the Effect language service (`check-tsc` is the plain compiler CI also runs) |
| `pnpm test --run <files>`                                | Vitest, targeted; never bare `pnpm test` (watch mode)                                        |
| `pnpm doctest --run`                                     | run TSDoc `import.meta.vitest` examples                                                      |
| `pnpm test-types`                                        | tstyche type tests                                                                           |
| `pnpm codegen`                                           | regenerate `// @barrel` sections; never edit them by hand                                    |
| `pnpm build`, `pnpm check-dist-types`, `pnpm pack-check` | build and verify the published package                                                       |
| `pnpm knip`                                              | unused files, exports and dependencies                                                       |
| `pnpm install-anvil`                                     | install the pinned anvil 1.10.0 into `.devnet/bin` (sha256-checked)                          |

Validate by change type:

| Change                      | Run                                                              |
| --------------------------- | ---------------------------------------------------------------- |
| runtime source or tests     | `pnpm lint-fix`, targeted `pnpm test --run <file>`, `pnpm check` |
| types or type tests         | targeted `pnpm test-types`, `pnpm check`                         |
| TSDoc examples              | `pnpm doctest --run`, `pnpm lint`                                |
| package exports or manifest | `pnpm build`, `pnpm check-dist-types`, `pnpm pack-check`         |
| docs only                   | `pnpm lint-fix`                                                  |

Report every check you could not run.

## Tooling

`tsc` is TypeScript 7 (tsgo) patched with the Effect language service by `effect-tsgo patch`
(`prepare`), so `pnpm check` reports Effect diagnostics. Lint is type-aware and runs the
`@effect/tsgo` presets, Effect's own rules (`effect/no-import-from-barrel-package`,
`effect/no-js-extension-imports`, `effect/no-bigint-literals`) and landmines. Fix what they report;
silence one only when the flagged pattern is the point, for the next line only, with
`// @effect-diagnostics-next-line <rule>:off` or `// oxlint-disable-next-line <rule>`.

The build is Effect's: `tsc -b` per package, then Babel's `annotate-pure-calls`; `dist/` mirrors
`src/` one file per module. `exports` points at `src` (so tests and the workspace run from source)
and `publishConfig.exports` at `dist` with the same keys. `changeset-publish` enables
`stripInternal`, so every internal export must carry `/** @internal */`.

Scripts in `scripts/` are TypeScript written in pure Effect (`Effect.gen`, `FileSystem`, `Path`,
`ChildProcess`, `NodeRuntime.runMain`); no Promises or Node built-ins.

## Dependencies

- Pin every dependency exactly (`.npmrc` sets `save-exact`) and use the latest release unless
  something blocks it; say why when it does.
- The published package declares `effect`, `@effect/platform-node` and `viem` as ranged peers.
- The pnpm catalog holds the shared toolchain. A release must be a day old before it installs
  (`minimumReleaseAge`); Effect and the Oxc tools are excluded and stay on their latest release.
- `@effect/tsgo` and `typescript` (and `oxlint-tsgolint`) move together: `effect-tsgo patch` fails
  on versions it does not support.

## Code guidelines

Load the `effect-conventions` skill before writing or reviewing code. In short:

- One public concept per PascalCase module in `src/effect/`; internals in `internal/camelCase.ts`
  tagged `/** @internal */`. Import Effect per module (`effect/Effect`), never the `effect` barrel,
  in library source. Relative imports end in `.ts`.
- Every module starts with a TSDoc block (`@stability`, `@since`) and every export has TSDoc
  ending in `@stability`, `@category`, `@since`, with ` ```ts import.meta.vitest ` examples.
- Expected failures are reasons of the single `DevnetError`; fail with `return yield* error`.
  The reason union is open: never promise exhaustive matching.
- Write `BigInt(1)`, not `1n`.
- No prose comments outside TSDoc in tests, scripts and config (landmines `no-comments`).

## Tests

Tests live in each package's `test/` folder and run through `@effect/vitest`; type tests live in
`typetest/` and run with tstyche. Tests run against real binaries (anvil, Alto, Docker): no test
doubles, no fixed sleeps, no retries or raised timeouts (landmines). Use `it.live` (or
`excludeTestServices`) for anything that waits on a real process, since `TestClock` does not
advance on its own.

## Commits and pull requests

Commits and PR titles follow Conventional Commits with kebab-case scopes; commitlint enforces it on
commit and the `PR title` workflow on pull requests. Add a changeset for every user-visible change
to `devnet`.

## Skills

| Skill                 | Load it when                                               |
| --------------------- | ---------------------------------------------------------- |
| `effect-conventions`  | Writing, reviewing, documenting or testing any Effect code |
| `package-development` | Adding, renaming or publishing a workspace package         |
| `dependencies`        | Adding, upgrading or removing a dependency                 |
| `changesets`          | A change affects a published package                       |

## Learning more about Effect

Before writing Effect code, read `node_modules/effect/AGENTS.md` completely and follow its links.
For anything it does not cover, search `node_modules/effect/src`. Never rely on Effect v3
knowledge.
