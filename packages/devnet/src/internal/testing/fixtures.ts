/**
 * The Vitest fixtures behind `devnetTest`: the worker's devnet (its slot, or a devnet of its own), the per-test
 * isolation and lease, the per-test account and one fixture per chain.
 *
 * @since 0.0.1
 */
import * as Result from "effect/Result"
import * as Crypto from "node:crypto"
import * as Fs from "node:fs"
import * as Path from "node:path"
import type { PrivateKeyAccount } from "viem/accounts"
import { inject, test as base } from "vitest"

import type * as Devnet from "../../effect/Devnet.ts"
import * as DevnetError from "../../effect/DevnetError.ts"
import type { SnapshotValue } from "../../effect/internal/snapshotStore.ts"
import type { DevnetHandle } from "../../effect/internal/surface.ts"
import { createDevnet } from "../../promise/createDevnet.ts"
import { bindSignal } from "../../promise/handle.ts"
import { attachWithIsolation, isolatedDevnet } from "../../promise/internal/attach.ts"
import { buildReport, type Cursor, cursorOf } from "./attachments.ts"
import { workerDevnet } from "./descriptor.ts"
import { slotIsolation, snapshotSlot } from "./slotHandle.ts"

/**
 * The options of `devnetTest`.
 *
 * @internal
 */
export interface FixtureOptions {
  readonly isolation?: "snapshot" | "none" | undefined
  readonly attachments?: "on-failure" | "always" | "never" | undefined
  readonly fund?: { readonly native?: bigint | undefined; readonly feeToken?: bigint | undefined } | undefined
}

/**
 * The keys of Vitest's test context (and devnet's own fixtures), which a chain fixture may not take.
 *
 * @internal
 */
export const contextKeys: ReadonlySet<string> = new Set([
  "task",
  "signal",
  "onTestFailed",
  "onTestFinished",
  "skip",
  "annotate",
  "expect",
  "bench",
  "devnet",
  "account"
])

interface Worker {
  readonly handle: DevnetHandle<Devnet.Devnet.Any>
  readonly session: string
  /** The slot's control channel; `undefined` for a devnet the worker started itself. */
  readonly control: { readonly url: string; readonly token: string; readonly slot: number } | undefined
  /** The slot's log file; a devnet of the worker's own has none (its logs stay in the worker). */
  readonly logFile: string | undefined
  /** Where reports of failures outside a test's body are written. */
  readonly reportsDir: string
  leased: boolean
}

const workers = new WeakMap<object, Worker>()

const unsupported = (capability: string, engine: string) =>
  new DevnetError.DevnetError({
    module: "vitest",
    method: "devnetTest",
    reason: new DevnetError.Unsupported({ capability, engine })
  })

const startWorker = async (config: Devnet.Devnet.Any, mode: "slot" | "file"): Promise<Worker> => {
  const found = workerDevnet(
    { descriptor: inject("devnet:descriptor"), attached: inject("devnet:attached") },
    process.env.VITEST_POOL_ID
  )
  if (Result.isFailure(found)) throw found.failure
  const source = found.success
  if (source === undefined) {
    // No devnet plugin: the worker starts a devnet of its own.
    const handle = await createDevnet(config as never, { handleSignals: false })
    return {
      handle: handle as never,
      session: Crypto.randomUUID(),
      control: undefined,
      logFile: undefined,
      reportsDir: Path.resolve(".devnet", "vitest", "reports"),
      leased: false
    }
  }
  const { control, manifest, reportsDir, session } = source
  if (mode === "file") {
    const handle = await isolatedDevnet(config, manifest, { handleSignals: false })
    return { handle: handle as never, session, control: undefined, logFile: undefined, reportsDir, leased: false }
  }
  const handle = await attachWithIsolation(config, manifest, {
    isolation: control === undefined ? { _tag: "Chains" } : slotIsolation(control, config.identifier)
  })
  return { handle: handle as never, session, control, logFile: source.logFile, reportsDir, leased: false }
}

interface ActiveTest {
  readonly worker: Worker
  readonly cursor: Cursor
  reported: boolean
}

// The tests running in this worker, by task id: where each began, for its report.
const active = new Map<string, ActiveTest>()

const chainsOf = (worker: Worker) =>
  Object.values((worker.handle as unknown as { readonly chains: Record<string, unknown> }).chains) as Parameters<
    typeof cursorOf
  >[0]

const reportOf = (test: ActiveTest, error: unknown) =>
  buildReport({ error, chains: chainsOf(test.worker), cursor: test.cursor, logFile: test.worker.logFile })

/**
 * Attaches the devnet report to a test from inside its body; once per test.
 *
 * @internal
 */
export const annotateReport = async (
  context: {
    readonly task: { readonly id: string }
    readonly annotate: (message: string, type?: string) => Promise<unknown>
  },
  error: unknown
): Promise<void> => {
  const test = active.get(context.task.id)
  if (test === undefined || test.reported) return
  test.reported = true
  await context.annotate(await reportOf(test, error), "devnet")
}

// A failure outside the body (a hook, the revert) cannot be annotated: its report goes to a file.
const writeReport = async (
  test: ActiveTest,
  task: TaskLike & { readonly result?: { readonly errors?: ReadonlyArray<unknown> } }
) => {
  const file = Path.join(
    test.worker.reportsDir,
    (task.file?.name ?? "unknown").replace(/[^\w.-]+/g, "_"),
    `${(task.fullName ?? task.name).replace(/[^\w.-]+/g, "_")}.log`
  )
  Fs.mkdirSync(Path.dirname(file), { recursive: true })
  // Written aside and renamed into place: a rename replaces a symlink at `file` instead of writing through it.
  const temporary = `${file}.${process.pid}.${Crypto.randomUUID()}.tmp`
  Fs.writeFileSync(temporary, await reportOf(test, task.result?.errors?.[0]), { flag: "wx" })
  Fs.renameSync(temporary, file)
  process.stderr.write(`devnet: the report of "${task.fullName ?? task.name}" is in ${file}\n`)
}

// Snapshots the worker's devnet and returns what reverts to it.
const snapshot = async (worker: Worker): Promise<() => Promise<void>> => {
  const { control, handle } = worker
  if (control !== undefined) return snapshotSlot(control)
  const own = handle as unknown as {
    readonly snapshot: () => Promise<SnapshotValue>
    readonly revert: (snapshot: SnapshotValue) => Promise<void>
    readonly reset: () => Promise<void>
  }
  const taken = await own.snapshot()
  // A test that reset the devnet dropped this snapshot: reset again, so the next test starts at the baseline.
  return () =>
    own.revert(taken).catch(async (error: unknown) => {
      if (!DevnetError.isDevnetError(error) || error.reason._tag !== "SnapshotNotFound") throw error
      await own.reset()
    })
}

interface TaskLike {
  readonly id: string
  readonly name: string
  readonly fullName?: string
  readonly concurrent?: boolean | undefined
  readonly file?: { readonly name: string }
  readonly result?: { readonly repeatCount?: number; readonly retryCount?: number }
}

/**
 * Builds the fixtures for a declaration: a slot's devnet shared by the worker's tests (`"slot"`), or a devnet of the
 * file's own (`"file"`, for `test.isolated()`).
 *
 * @internal
 */
export const makeTest = (config: Devnet.Devnet.Any, options: FixtureOptions, mode: "slot" | "file") => {
  const isolation = options.isolation ?? inject("devnet:options")?.isolation ?? "snapshot"
  const attachments = options.attachments ?? inject("devnet:options")?.attachments ?? "on-failure"
  const chainFixtures = Object.fromEntries(
    Object.keys(config.chains)
      .filter((name) => !contextKeys.has(name))
      .map((name) => [
        name,
        async ({ devnet }: { readonly devnet: Record<string, unknown> }, use: (value: unknown) => Promise<void>) =>
          use(devnet[name])
      ])
  )
  return base.extend({
    devnet: [
      // Vitest reads a fixture's dependencies from its first parameter, which must be a destructuring pattern.
      // oxlint-disable-next-line no-empty-pattern
      async ({}, use: (value: DevnetHandle<Devnet.Devnet.Any>) => Promise<void>) => {
        const worker = await startWorker(config, mode)
        workers.set(worker.handle, worker)
        try {
          await use(worker.handle)
        } finally {
          await worker.handle.stop()
        }
      },
      { scope: mode === "slot" ? "worker" : "file" }
    ],
    devnetIsolation: [
      async (
        { devnet, onTestFailed, onTestFinished, signal, task }: {
          readonly devnet: object
          readonly signal: AbortSignal
          readonly onTestFailed: (handler: (context: { readonly task: TaskLike }) => Promise<void>) => void
          readonly onTestFinished: (handler: () => void) => void
          readonly task: TaskLike
        },
        use: (value: undefined) => Promise<void>
      ) => {
        const worker = workers.get(devnet)!
        if (attachments !== "never") {
          const test: ActiveTest = { worker, cursor: cursorOf(chainsOf(worker), worker.logFile), reported: false }
          active.set(task.id, test)
          onTestFailed(async ({ task: failed }) => {
            if (!test.reported) await writeReport(test, failed)
          })
          onTestFinished(() => void active.delete(task.id))
        }
        if (task.concurrent === true || worker.leased) {
          throw unsupported(
            "concurrent tests on one devnet",
            "a devnet slot, whose tests run one at a time; remove test.concurrent (parallelism comes from more " +
              "workers, each with a slot of its own)"
          )
        }
        // The test's calls end with the test (a timeout aborts `signal`); the revert after it must not.
        const run = async () => {
          bindSignal(worker.handle, signal)
          try {
            await use(undefined)
          } finally {
            bindSignal(worker.handle, undefined)
          }
        }
        worker.leased = true
        try {
          if (isolation === "none") return await run()
          const revert = await snapshot(worker)
          try {
            await run()
          } finally {
            await revert()
          }
        } finally {
          worker.leased = false
        }
      },
      { auto: true }
    ],
    account: async (
      // Depends on the isolation fixture, so the account is funded after the test's snapshot and reverted with it.
      { devnet, devnetIsolation, task }: {
        readonly devnet: object
        readonly devnetIsolation: undefined
        readonly task: TaskLike
      },
      use: (value: PrivateKeyAccount) => Promise<void>
    ) => {
      void devnetIsolation
      const worker = workers.get(devnet)!
      const label = [
        worker.session,
        task.file?.name ?? "",
        task.fullName ?? task.name,
        task.result?.repeatCount ?? 0,
        task.result?.retryCount ?? 0
      ].join(" > ")
      const fund = options.fund
      await use(
        await worker.handle.accounts.derive(label, {
          fund: {
            ...(fund?.native === undefined ? {} : { ether: fund.native }),
            ...(fund?.feeToken === undefined ? {} : { feeToken: fund.feeToken })
          }
        })
      )
    },
    ...chainFixtures
  } as never)
}
