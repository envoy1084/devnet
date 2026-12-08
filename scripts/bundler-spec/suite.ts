/**
 * What `bundler-spec run` knows about eth-infinitism's bundler-spec-tests: the pinned commit, how its Python
 * dependencies are installed, how known outcomes match tests, and what a run's results mean.
 */

/** The suite's repository and the commit the dev bundler is held to. */
export const suite = {
  repository: "https://github.com/eth-infinitism/bundler-spec-tests.git",
  commit: "17bd608d96bc4676a5fdb9fda1a5d9dfaac0a38e",
  // The submodules the single-bundler tests need; @rip7560 (an SSH URL) is for RIP-7560 tests only.
  submodules: ["@account-abstraction", "spec"]
} as const

/** The solc the suite compiles its contracts with. */
export const solcVersion = "0.8.28"

/** What the spec's `scripts/build.js` (openrpc.json for the RPC schema tests) imports, at the versions it declares. */
export const specBuildDependencies = {
  "js-yaml": "4.1.0",
  "json-schema-merge-allof": "0.8.1",
  "@open-rpc/schema-utils-js": "1.15.0"
} as const

/**
 * The pinned packages of the suite's `pdm.lock`, as `name==version` lines for `uv pip install --no-deps`: PDM itself
 * no longer installs this lock format. pywin32 is Windows-only, and the lock records no markers.
 */
export const requirementsFromLock = (lock: string): ReadonlyArray<string> =>
  lock
    .split("[[package]]")
    .slice(1)
    .flatMap((block) => {
      const name = /^name = "([^"]+)"/m.exec(block)?.[1]
      const version = /^version = "([^"]+)"/m.exec(block)?.[1]
      return name === undefined || version === undefined || name === "pywin32" ? [] : [`${name}==${version}`]
    })

/** Known outcomes: tests to skip (cannot run on anvil) and strict xfails (known gaps), each with its reason. */
export interface Expectations {
  readonly skip: Readonly<Record<string, string>>
  readonly xfail: Readonly<Record<string, string>>
}

/** Whether an expectation's id names `nodeId`: the id itself, or a prefix of it (a module, or a test's parameters). */
export const matches = (id: string, nodeId: string): boolean =>
  nodeId === id || nodeId.startsWith(`${id}[`) || nodeId.startsWith(`${id}::`)

/** Expectations that name no test of the run: renamed or removed upstream, and to be dropped. */
export const staleExpectations = (expectations: Expectations, nodeIds: ReadonlyArray<string>): ReadonlyArray<string> =>
  [...Object.keys(expectations.skip), ...Object.keys(expectations.xfail)].filter((id) =>
    !nodeIds.some((nodeId) => matches(id, nodeId))
  )

/** A pytest outcome, as the plugin records it. */
export type Outcome = "passed" | "failed" | "skipped" | "error" | "xfailed" | "xpassed"

/** A run's counts, and what fails it: failures, errors, and xfails that pass. */
export interface Summary {
  readonly counts: Readonly<Record<Outcome, number>>
  readonly problems: ReadonlyArray<string>
}

export const summarize = (results: Readonly<Record<string, Outcome>>): Summary => {
  const counts: Record<Outcome, number> = { passed: 0, failed: 0, skipped: 0, error: 0, xfailed: 0, xpassed: 0 }
  const problems: Array<string> = []
  for (const [nodeId, outcome] of Object.entries(results).sort(([a], [b]) => a.localeCompare(b))) {
    counts[outcome]++
    if (outcome === "failed" || outcome === "error") problems.push(`${outcome}: ${nodeId}`)
    if (outcome === "xpassed") problems.push(`passes now, remove its xfail: ${nodeId}`)
  }
  return { counts, problems }
}

/** A Markdown summary of a run, for the job summary. */
export const formatSummary = (summary: Summary, entryPoint: string): string =>
  [
    `## bundler-spec-tests (${suite.commit.slice(0, 8)}, EntryPoint ${entryPoint})`,
    "",
    "| Passed | Failed | Errors | Skipped | Expected failures | Unexpected passes |",
    "| --- | --- | --- | --- | --- | --- |",
    `| ${summary.counts.passed} | ${summary.counts.failed} | ${summary.counts.error} | ${summary.counts.skipped} | ${summary.counts.xfailed} | ${summary.counts.xpassed} |`,
    ...(summary.problems.length === 0 ? [] : ["", ...summary.problems.map((problem) => `- ${problem}`)])
  ].join("\n")
