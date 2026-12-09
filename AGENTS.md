# devnet repository guide

devnet is a pnpm workspace written in TypeScript 7 with Effect v4, laid out like the Effect
repository. Read this file before changing anything, then load the skills under [Skills](#skills)
that match the task.

## Workspace map

- `packages/devnet`: `devnet`, local blockchain environments for viem: chains, account abstraction
  and Tempo, built on Effect. The package root (`src/index.ts`) is the Promise API; the Effect API
  lives in `src/effect/` (`devnet/effect`, a generated `@barrel`), one module per file.
- `packages/*`: publishable packages, each with its own public boundary.
- `apps/*`: runnable applications (private).
- `scripts/`: the repository's tooling, one Effect CLI (`node scripts/bin.ts <command>`).
- `scratchpad/`: ad hoc probes: `scratchpad/<name>.ts`, run with `node`, deleted afterwards (git
  ignores everything there but its skeleton).
- `.changeset/`: pending release notes.

Dependencies point inward: apps depend on packages, packages never depend on apps.

## Commands

| Command               | What it does                                                                     |
| --------------------- | -------------------------------------------------------------------------------- |
| `pnpm check`          | Everything CI runs, in order. Run it before every push.                          |
| `pnpm check:core`     | `pnpm check` without the Alto and Rundler suites; the release runs it            |
| `pnpm typecheck`      | Type-check everything with tsrs (TypeScript 7 + Effect diagnostics)              |
| `pnpm lint`           | oxlint with Effect's rules (`lint:fix` applies fixes)                            |
| `pnpm format`         | Format with dprint (`format:check` only checks)                                  |
| `pnpm test`           | Run the Vitest suites once (`test:watch` for watch mode)                         |
| `pnpm test:processes` | The devnet/vitest and CLI tests, which spawn whole processes, one file at a time |
| `pnpm test:bundlers`  | Alto and Rundler backends and the bundler conformance suite                      |
| `pnpm build`          | `tsc -b`, then each package's build                                              |
| `pnpm circular`       | Fail on import cycles between modules                                            |
| `pnpm test:types`     | Type tests (`packages/*/typetest/*.tst.ts`) with tstyche                         |
| `pnpm test:docs`      | Run the `ts import.meta.vitest` examples in TSDoc                                |
| `pnpm docs:check`     | Check TSDoc against the documentation rules                                      |
| `pnpm codegen`        | Regenerate the `@barrel` sections of `index.ts`                                  |
| `pnpm check:dist`     | Type-check the built declarations like a consumer                                |
| `pnpm pack:check`     | Pack each package and check it with publint and attw                             |
| `pnpm changeset`      | Record a change to a published package                                           |
| `pnpm stress`         | The Vitest fixture suite twice at once, `--repeats 20`, shuffled                 |

`pnpm typecheck:tsc` runs the official `tsc` and is for CI. Agents use `pnpm typecheck`.

## Validation

Use the narrowest validation that covers the change, then `pnpm check` before pushing:

| Change                         | Validation                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------- |
| Source or tests                | `pnpm lint:fix`, `pnpm format`, `pnpm test <file>`, `pnpm typecheck`         |
| Public API                     | Also `pnpm docs:check`, and `pnpm codegen` when a module is added or removed |
| Type-level behaviour           | `pnpm test:types <file>`, `pnpm typecheck`                                   |
| TSDoc examples                 | `pnpm test:docs <file>`, `pnpm docs:check`                                   |
| Exports, `package.json`, build | `pnpm build`, `pnpm check:dist`, `pnpm pack:check`                           |
| `devnet/vitest` or slots       | Also `pnpm test:processes`, then `pnpm stress`                               |
| Docs only                      | `pnpm format`                                                                |

Report every command you could not run.

## Tooling

Configuration lives at the root: `dprint.json`, `.oxlintrc.json`, `tsconfig.base.json` (compiler
options and the Effect language service), `tsconfig.packages.json` and `tsconfig.tests.json`
(project references), `vitest.config.ts`, `lefthook.yml`, `commitlint.config.ts`.

TypeScript is TypeScript 7 (tsgo), patched with the Effect language service by `pnpm install`
(`effect-tsgo patch`), so `pnpm typecheck` reports Effect diagnostics. Fix what they flag; silence
one only when the flagged pattern is the point, for the next line only
(`// @effect-diagnostics-next-line <rule>:off`). oxlint runs Effect's own rules
(`@effect-kit/oxc`): import modules (`effect/Effect`), not barrels; relative imports end in `.ts`;
`Array<T>`, not `T[]`. Never disable a rule file-wide.

Packages export their source during development (`"./*": "./src/*.ts"`) and their build when
published (`publishConfig.exports` → `dist`), so tests and type checks never need a build. Builds
are `tsc -b` plus Babel's pure-call annotations, so bundlers tree-shake them like Effect.

## Repository scripts

Every repository script is a command of the Effect CLI in `scripts/`: `scripts/commands/<name>.ts`,
registered in `scripts/cli.ts` and run as `node scripts/bin.ts <name>` (root `package.json` scripts
call it). No JavaScript under `scripts/`: `pnpm lint` fails on `.js`/`.mjs`/`.cjs` files there.

- Keep commands thin: flags and wiring in the command, logic in exported functions that
  `scripts/test/<name>.test.ts` tests with real temporary folders (`FileSystem.makeTempDirectoryScoped`).
- Fail with the CLI's errors (`CheckFailed` for problems found, `ToolFailed` for a tool that failed);
  `scripts/bin.ts` reports them and sets the exit code. Run other tools through the `Tools` service.
- Config files (`vitest.config.ts`, `commitlint.config.ts`) are plain TypeScript: their tools load
  them.

## Dependencies

- Root and development dependencies are exact versions; published packages declare ranges
  (`^4.1.5`) for `dependencies` and `peerDependencies`. `effect` is a peer of every library.
- The pnpm catalog holds versions more than one package.json uses.
- New releases must be a day old before they install (`minimumReleaseAge`), except `effect`,
  `@effect/*` and `@effect-kit/*`. Dependency install scripts are denied unless listed in
  `allowBuilds`.

## Code guidelines

Load the `effect-conventions` skill before writing or reviewing code.

- Name things for what they are in the domain, consistently: one name per concept.
- Use what exists before writing a helper: Effect (`Array`, `String`, `Option`, `Schema`,
  `Predicate`, …), then the workspace's own modules. Never create catch-all `utils` or `helpers`.
- Inline one-off logic; extract only substantial or reused logic into a specifically named module.
- Separate logical blocks with a blank line (setup, validation, execution, result); dprint does not.
- Public functions declare their signatures explicitly, as Effect does
  (`export const make: <A>(a: A) => X<A> = …`). Preserve existing public APIs when cleaning up.
- Comments explain why, not what.

### Effect code

- One public concept per PascalCase module in `src/effect/` (`Logs.ts`, main type `Logs.Logs`);
  implementation details in `src/effect/internal/camelCase.ts`, every export there `/** @internal */`.
- Import Effect per module (`import * as Effect from "effect/Effect"`), never the `effect` barrel, in
  library source; type-only imports are `import type`; relative imports end in `.ts`.
- Data types are an `interface` plus a prototype object built with `Object.create`, never classes:
  a private string TypeId (`"~devnet/effect/Logs"`), `Pipeable.Prototype`, `Inspectable.BaseProto`
  (`toJSON` returns `{ _id: "Logs", … }`), `Equal`/`Hash` where equality means something, and an
  `isX` guard built on `Predicate.hasProperty`.
- Binary operations are `dual`: data-last overload first, then data-first with `self` first.
- Options are one inline `readonly` object with `?: T | undefined` fields.
- Constructors are `make`, `empty`, `fromX`; guards `isX`; unchecked variants end in `Unsafe`;
  layers are module-level `layer` / `layerX`; defaults that callers may override are
  `Context.Reference`s keyed `"devnet/<Module>/<Name>"`; services are `Context.Service` keyed
  `"devnet/<Module>"`, built with `X.of({ … })`.
- Reusable effectful functions are `Effect.fnUntraced(function*() { … })` inside the library and
  `Effect.fn("Module.method")` at boundaries that deserve a span; never `(…) => Effect.gen(…)`.
  Fail with `return yield* error`.
- Expected failures are reasons of `DevnetError` (see [devnet specifics](#devnet-specifics));
  defects are bugs. Never swallow an error into a default value. Errors and logs never carry
  secrets: pass URLs and free text through `Redaction` first.
- Time comes from `Clock`, configuration from `Config` (never `process.env`), resources from
  `Scope`. Library code never runs effects (`runPromise`, `runSync`) except at the Promise API
  boundary.
- `BigInt(…)`, not `1n`, in library source (`effect/no-bigint-literals`).

### TSDoc

Every module file starts with a module block (`@stability`, `@since`), and every export of a
published package has TSDoc:

- One practical description paragraph; functions start with a present-tense verb (`Creates`,
  `Returns`, `Checks`).
- Optional sections, in this order and each at most once: `**When to use**` (starts with `Use to`
  or `Use when`), `**Details**` (behaviour the signature does not show), `**Gotchas**` (edge
  cases and failure modes).
- Examples as `**Example** (Title)` sections with exactly one `` ```ts import.meta.vitest `` fence and
  `// =>` assertions, run by `pnpm test:docs`; examples that need processes or the network use a
  plain `` ```ts `` fence. Never `@example`.
- Tags in this order: `@see {@link X} for …`, `@stability unstable` (0.x), one `@category` from
  Effect's list (`models`, `constructors`, `combinators`, `guards`, `getters`, `services`,
  `layers`, `references`, `errors`, `reasons`, `utils`, `utility types`, …), `@since 0.0.1`.
- Members of interfaces and service shapes may have TSDoc, never `@category`.

## Tests

Tests live in each package's `test/` folder, mirroring `src/` (`src/effect/Logs.ts` →
`test/effect/Logs.test.ts`), import the package by name (`devnet/effect/Logs`), and use
`@effect/vitest` (`it`, `it.effect`, `it.live`, `assert`), never `vitest` directly. Write the tests a
behaviour needs: the documented contract, its failure cases and regressions; leave what the type
checker proves to `typetest/`. The landmines rules are enforced: no test doubles (use real
implementations, test layers, MSW for the network), no fixed sleeps (`TestClock`, or await a
signal), no polling races, no retries.

- One `describe("Module", …)` per file, nested `describe` per function; test names are lowercase
  sentences stating the behaviour (`"keeps the last capacity lines"`).
- File names: `*.test.ts`; shared helpers `*.test-utils.ts`; data and programs the tests run
  `test/fixtures/*.fixture.ts` (never collected as tests).
- Internal modules are reached through the `tsconfig.tests.json` path aliases
  (`devnet/effect/internal/ringBuffer`), and only when no public function carries the behaviour yet.
- Failures: `const error = yield* Effect.flip(program)`, then assert on `error.reason._tag` and its
  fields.
- **Effect API only.** Tests drive devnet through its Effect API, never by wrapping Promises in
  `Effect.promise`/`Effect.tryPromise`. viem calls go through `use(client, (c) => …)` and the Effect
  verbs (`mine`, `setBalance`, `impersonate`, …), so every test also exercises error mapping and
  interruption; raw HTTP and JSON-RPC go through `test/http.test-utils.ts` (`rpc`, `post`, `status`,
  `isRefused`). A test of the viem layer uses the shared anvil of `test/viem/chain.test-utils.ts`
  (`layer(TestChain.layer)`) and wraps each test in `isolated`, a snapshot reverted afterwards.
  The exception is `test/promise/`: it tests the Promise API itself, so its tests are `async` bodies
  calling the facade, with helpers in `test/promise/promise.test-utils.ts`.
- Every test has Vitest's default 5 s, and `landmines/no-flake-masking` forbids raising it: a test
  that needs longer belongs in smaller tests or a hook. A timeout appears in a test only when its
  expiry is the behaviour under test.
- **Processes.** Tests that start a process (anvil, a fixture program run with `process.execPath`)
  spawn it inside the test's scope with `forceKillAfter`, use `it.live` (or `it.effect` with
  `Effect.provideService(Clock.Clock, …)` when the point is that the code ignores `TestClock`), and
  wait on a log line, a request counter or the exit status. The devnet project's global setup
  (`test/setup/strayProcesses.ts`) fails the run, and kills them, when a fixture or an orphaned
  anvil outlives the tests: never leave a process running.

Type tests live in `packages/*/typetest/*.tst.ts` and run with tstyche, which uses TypeScript 6.0.3
rather than tsgo. Assert structure and rejections there (`toBe`, `not.toBeCallableWith`); assert the
exact diagnostic text users see with `pnpm typeperf`, which compiles
`packages/devnet/typeperf/suites/messages/*.ts` on tsgo and matches each `// devnet-expect: <text>`
marker against an error on the next line. `pnpm typeperf` also enforces compile budgets
(instantiations and types per fixture, check time, ratios) from `packages/devnet/typeperf/config.json`
and `thresholds.json`; run `pnpm typeperf --update` only for an intended increase, and justify it in
the commit body.

## Commits and pull requests

Conventional Commits with kebab-case scopes (`feat(core): add retries`); commitlint checks commits
and the `PR title` workflow checks PR titles, because PRs are squash-merged.
Add a changeset for every change a consumer of a published package can observe.

## devnet specifics

- Tests run against real binaries: anvil 1.10.1 (`foundryup --install v1.10.1`; CI installs it with
  `foundry-rs/foundry-toolchain`), later Alto, Rundler and Docker. No test doubles: start the real
  process, use `it.live` (or `excludeTestServices`) when waiting on it, since `TestClock` never
  advances on its own.
- Every failure of the devnet lifecycle is a reason of the single `DevnetError`; its reason union is
  open, so never promise exhaustive matching.
- `devnet/viem` is plain viem: its errors extend viem's `BaseError` and viem's own errors pass through
  unchanged. It never imports Effect, which the lint override on `src/viem/**` and
  `test/viem/effectFree.test.ts` (source, and `dist` in CI) enforce. On the Effect side, `use` maps
  viem errors to `DevnetError` reasons by name (`internal/viemError.ts`), keeping the viem error as
  the `cause`; anything else thrown inside `use` is a defect.
- Redact before storing: build a `Redaction` from every URL and header that may hold a secret, hand it
  to `Logs.make`, and put only `Redaction.url(...)` hosts in error fields. No secret reaches a log
  line, an error or a failing test's output.
- Binaries resolve in a fixed order (`Binary.resolve`): explicit path, `DEVNET_ANVIL_BINARY` /
  `DEVNET_RUNDLER_BINARY`, `$FOUNDRY_DIR/bin` and `~/.foundry/bin` (anvil), `PATH`, then a
  sha256-pinned download only with `DEVNET_DOWNLOAD=1` (into `DEVNET_CACHE_DIR`). Read environment
  variables through `Config`, so tests supply them with `ConfigProvider.fromUnknown` instead of
  changing `process.env`. `DEVNET_DOWNLOAD_E2E=1` runs the real download check against GitHub.
- Processes: start chain nodes with `Backend` and helper processes with `Sidecar`; both run through
  one supervisor (`src/effect/internal/supervisor.ts`) whose step order is the design (budget, logs,
  launch, "stopping" mark, pumps, exit watcher, readiness, handle). Each process is its own process
  group, stopped with `SIGTERM` then `SIGKILL` after `Backend.ForceKillAfter`; readiness runs outside
  any `acquireRelease` acquisition so interruption kills a half-started process. Pid files go to
  `DEVNET_STATE_DIR`; `Backend.sweep` stops orphans of dead owners. Never provide a context captured
  at layer build (`Effect.provideContext`) inside a method: it replaces the caller's `Scope`, and the
  process then lives as long as the layer; provide the individual services instead.
- Bun works with Node's platform services (manual smoke); Windows is best effort and not in CI.
- Bumping anvil: update `src/effect/internal/anvilFlags.ts` until `pnpm anvil-flags` passes
  (`node scripts/bin.ts anvil-flags --draft` prints entries for new flags), add a table to
  `src/effect/internal/hardforkTables.ts`, update the CI pin and `Binary.anvil`, recapture the help
  fixtures, and run the conformance suite (`test/effect/Anvil.conformance.test.ts`).
- Publish builds strip `@internal` declarations (`pnpm release:build` runs
  `node scripts/bin.ts release strip-internal`), so internal exports must carry `/** @internal */`
  and public signatures must never mention them.
- Reserved names have one source, `src/effect/internal/reserved.ts`: the type-level checks
  (`internal/validation.ts`) and the runtime ones (`internal/names.ts`) both read it, and a runtime
  rule throws the same text as its type error. Adding a member to the chain or devnet handle means
  adding its name there.
- The devnet runtime is scope-driven: each startup node (`internal/startup.ts`) runs in a scope
  forked from the layer scope after its predecessors finish, so teardown order follows dependencies
  without bookkeeping; a chain's node lives in its own child scope so `restart` can replace it.
  Assert ordering through `StartupObserver` events, never timing.
- Setup modules (`internal/setupModule.ts` declarations, `setupContext.ts`, `setupPipeline.ts`,
  `moduleCache.ts`) run in a `setup:<chain>` startup node after the chain: in dependency order,
  through the layered cache, with automine on. Their data is stored encoded (`moduleData.ts`) in the
  manifest and the cache, and every process rebuilds outputs from it with `expose`; workers and
  isolated devnets never run setup. Tests that start setup modules run with `DEVNET_CACHE=off`
  (the devnet project's env) unless they provide `SetupModule.CacheMode` and a temporary
  `SetupModule.CacheDirectory`.
- Contract bytecode is generated, never hand-edited: `pnpm bytecode` compiles
  `packages/devnet/contracts` (shipped mocks, vendored Solady) and `test/fixtures/contracts` (test
  contracts) with forge and writes `src/modules/internal/*/bytecode.ts`, the fixture modules next to
  their `.sol` files and `THIRD_PARTY_NOTICES.md` (all excluded from dprint). Third-party runtime code
  is data of record in `contracts/data/<id>.json` with its source, license and hash in
  `contracts/bytecode.sources.json`; `pnpm bytecode --check` runs in CI.
- Built-in modules (`src/modules/*.ts`, exported as `devnet/modules/<name>`) are setup modules whose
  helpers write storage instead of sending transactions where they can, on chain time, and run one
  at a time per contract (`internal/serial.ts`).
- The dev bundler (`src/effect/DevBundler.ts`, `internal/bundler/`) keeps no copy of the chain: its
  mempool is one immutable value in a `Ref` (so its isolation participant snapshots by reference),
  and receipts, nonces and lookups are read from the node on each request. Simulation runs Alto's
  `EntryPointSimulations` through state overrides (in place of the EntryPoint's code for v0.7,
  through `delegateAndRevert` from a separate address for v0.8 and v0.9, since their
  `senderCreator()` calls itself), and validity windows are judged at the pending block's time,
  never `Date.now()`. Tests deploy the real EntryPoints from `aaContracts`
  (`test/effect/bundler/bundler.test-utils.ts`); `DevBundler.regressions.test.ts` holds the
  revert and time-travel flake classes and runs with `--repeats 20` after bundler changes.
- The `aa` module (`src/modules/aa.ts`, `internal/aa/`) is a setup module with a start half: `setup`
  replays CREATE2 calldata from the bytecode data (`catalogue.ts` loads each vendor's data lazily),
  `start` runs the bundler backend (`src/effect/Bundler.ts`; Alto and Rundler register their own),
  the paymaster (`paymaster/`) and one server per chain, and builds the outputs (`outputs.ts`) for
  both handles. Its tests use real accounts from the module itself, sponsored where they can, and
  isolate each test with `Snapshot.take` / `revert`.
- Contract debugging lives in the Effect-free viem layer: artifacts (`src/viem/artifact.ts`, one parser for
  Foundry and Hardhat; `src/artifacts.ts` reads files), deploys (`actions/deploy.ts`), decoding
  (`decode.ts`, `signatures.ts`) and traces (`actions/tracing.ts`, `internal/traceOnFailure.ts`), all
  naming contracts through the transport's ABI registry. `devnet/assert` (`src/assert.ts`,
  `src/internal/assert/`) must load without Effect (`test/viem/effectFree.test.ts`); `Assert`, `Trace`
  and `Artifact` in `devnet/effect` wrap them. Clients that run simulations meant to revert (the dev
  bundler) use a transport without `traceOnFailure`.
- The Promise API (`src/promise/`) is a facade over the Effect core; every Promise surface follows
  these rules:
  1. A member is a one-liner over `run(state, method, effect, options)` (`promise/internal/runtime.ts`),
     which owns the rejection contract; no other `runPromise` in facades.
  2. Members are declared on hand-written types with TSDoc, and their parity with the Effect members
     is checked by `Parity` (`effect/internal/surface.ts`) in a type test.
  3. Every async member takes a trailing `options?: CallOptions` (`{ signal }`).
  4. Streams become `iterate(state, stream, options)`; scoped effects become
     `toAsyncDisposable(state, method, effect, options)`.
  5. Errors are the core's classes; clients keep viem's errors.
  6. Modules add Promise fields through `Module.Instance.promise(chain, run)`.
- Plans, research and progress notes live in `research/` (never committed).

## Skills

Installed globally (`npx skills add envoy1084/skills`); repository-specific skills go in
`.agents/skills/`.

| Skill                 | Load it when                                               |
| --------------------- | ---------------------------------------------------------- |
| `effect-conventions`  | Writing, reviewing, documenting or testing any Effect code |
| `package-development` | Adding, renaming or publishing a workspace package         |
| `dependencies`        | Adding, upgrading or removing a dependency                 |
| `changesets`          | A change affects a published package                       |

## Learning more about Effect

Before writing Effect code, read `node_modules/effect/AGENTS.md` completely and follow its links
when needed. For anything it does not cover, search `node_modules/effect/src`. Never rely on
Effect v3 knowledge.
