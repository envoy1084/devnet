/**
 * The Vitest fixtures behind `devnetTest`: the worker's devnet (its slot, or a devnet of its own), the per-test
 * isolation and lease, the per-test account and one fixture per chain.
 *
 * @since 0.0.1
 */
import * as Result from "effect/Result"
import * as Crypto from "node:crypto"
import type { PrivateKeyAccount } from "viem/accounts"
import { inject, test as base } from "vitest"

import type * as Devnet from "../../effect/Devnet.ts"
import * as DevnetError from "../../effect/DevnetError.ts"
import type { SnapshotValue } from "../../effect/internal/snapshotStore.ts"
import type { DevnetHandle } from "../../effect/internal/surface.ts"
import { createDevnet } from "../../promise/createDevnet.ts"
import { attachDevnet, isolatedDevnet } from "../../promise/internal/attach.ts"
import { decodeDescriptor, pickSlot } from "../../vitest/descriptor.ts"
import { callControl } from "./control.ts"

/**
 * The options of `devnetTest`.
 *
 * @internal
 */
export interface FixtureOptions {
  readonly isolation?: "snapshot" | "none" | undefined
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
  const provided = inject("devnet:descriptor")
  if (provided === undefined) {
    // No devnet plugin: the worker starts a devnet of its own.
    const handle = await createDevnet(config as never, { handleSignals: false })
    return { handle: handle as never, session: Crypto.randomUUID(), control: undefined, leased: false }
  }
  const descriptor = decodeDescriptor(provided)
  const slot = pickSlot(descriptor, process.env.VITEST_POOL_ID)
  if (Result.isFailure(slot)) throw slot.failure
  if (mode === "file") {
    const handle = await isolatedDevnet(config, slot.success.manifest, { handleSignals: false })
    return { handle: handle as never, session: descriptor.session, control: undefined, leased: false }
  }
  const handle = await attachDevnet(config, slot.success.manifest)
  return {
    handle: handle as never,
    session: descriptor.session,
    control: { ...descriptor.control, slot: slot.success.poolId },
    leased: false
  }
}

// Snapshots the worker's devnet and returns what reverts to it.
const snapshot = async (worker: Worker): Promise<() => Promise<void>> => {
  const { control, handle } = worker
  if (control !== undefined) {
    const { id } = await callControl(control, "devnet_snapshot", { slot: control.slot })
    return async () => void await callControl(control, "devnet_revert", { slot: control.slot, id, release: true })
  }
  const taken: SnapshotValue = await (handle as unknown as { snapshot: () => Promise<SnapshotValue> }).snapshot()
  return () => (handle as unknown as { revert: (snapshot: SnapshotValue) => Promise<void> }).revert(taken)
}

interface TaskLike {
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
        { devnet, task }: { readonly devnet: object; readonly task: TaskLike },
        use: (value: undefined) => Promise<void>
      ) => {
        const worker = workers.get(devnet)!
        if (task.concurrent === true || worker.leased) {
          throw unsupported(
            "concurrent tests on one devnet",
            "a devnet slot, whose tests run one at a time; remove test.concurrent, or use isolation \"none\" " +
              "with your own locking"
          )
        }
        worker.leased = true
        try {
          if (isolation === "none") return await use(undefined)
          const revert = await snapshot(worker)
          try {
            await use(undefined)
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
