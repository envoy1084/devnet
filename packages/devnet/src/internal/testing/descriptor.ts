/**
 * What the main process hands each test worker: the control endpoint and one manifest per slot. JSON and
 * structured-clone safe, so it crosses Vitest's `provide`/`inject`.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

import * as Devnet from "../../effect/Devnet.ts"
import * as DevnetError from "../../effect/DevnetError.ts"

/**
 * The schema of `Descriptor`, to check one that crossed a process boundary.
 *
 * @stability unstable
 * @category schemas
 * @since 0.0.1
 */
export const Descriptor = Schema.Struct({
  version: Schema.Literal(1),
  /** A random id per run: part of per-test account labels and log paths. */
  session: Schema.String,
  fingerprint: Schema.String,
  control: Schema.Struct({ url: Schema.String, token: Schema.String }),
  /** Where workers write reports of failures outside a test's body. */
  reportsDir: Schema.String,
  /** Slot `i` serves the worker whose `VITEST_POOL_ID` is `i + 1`. */
  slots: Schema.Array(Schema.Struct({
    poolId: Schema.Number,
    manifest: Devnet.Manifest,
    /** Every log line of the slot's processes, prefixed with its chain and source. */
    logFile: Schema.String
  }))
})

/**
 * What devnet's global setup gives each worker (`inject("devnet:descriptor")`): the run's session id, the
 * declaration's fingerprint, the control channel, and one manifest and log file per slot.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Descriptor = typeof Descriptor.Type

/**
 * A descriptor's slot.
 *
 * @internal
 */
export type DescriptorSlot = Descriptor["slots"][number]

/**
 * Decodes a descriptor that crossed a process boundary.
 *
 * @internal
 */
export const decodeDescriptor: (u: unknown) => Descriptor = Schema.decodeUnknownSync(Descriptor)

/**
 * The slot of the worker with this `VITEST_POOL_ID`, or `Unsupported` when the run has more workers than slots.
 *
 * @internal
 */
export const pickSlot = (
  descriptor: Descriptor,
  poolId: string | undefined
): Result.Result<DescriptorSlot, DevnetError.DevnetError> => {
  const index = Number(poolId) - 1
  const slot = Number.isInteger(index) ? descriptor.slots[index] : undefined
  if (slot !== undefined) return Result.succeed(slot)
  return Result.fail(
    new DevnetError.DevnetError({
      module: "vitest",
      method: "pickSlot",
      reason: new DevnetError.Unsupported({
        capability: `a worker with VITEST_POOL_ID ${poolId ?? "(unset)"}`,
        engine: `a run with ${descriptor.slots.length} devnet slot(s); set test.maxWorkers to at most ` +
          `${descriptor.slots.length}, or raise the plugin's slots`
      })
    })
  )
}

/**
 * What the global setup provides (`devnet:attached`) when the run uses a devnet another process runs (`devnet up`):
 * its manifest, with the run's session id and where reports go.
 *
 * @internal
 */
export interface AttachedRun {
  readonly session: string
  readonly manifest: Devnet.Manifest
  readonly reportsDir: string
}

/**
 * The devnet a worker uses: a slot (with its control channel and log file), or a devnet another process runs (no
 * control channel: the worker isolates the chains itself).
 *
 * @internal
 */
export interface WorkerDevnet {
  readonly manifest: Devnet.Manifest
  readonly session: string
  readonly reportsDir: string
  readonly control: { readonly url: string; readonly token: string; readonly slot: number } | undefined
  readonly logFile: string | undefined
}

/**
 * The devnet of the worker with this `VITEST_POOL_ID`, from what the global setup provided; `undefined` without
 * devnet's global setup.
 *
 * @internal
 */
export const workerDevnet = (
  provided: { readonly descriptor: unknown; readonly attached: AttachedRun | undefined },
  poolId: string | undefined
): Result.Result<WorkerDevnet | undefined, DevnetError.DevnetError> => {
  const { attached } = provided
  if (attached !== undefined) return Result.succeed({ ...attached, control: undefined, logFile: undefined })
  if (provided.descriptor === undefined) return Result.succeed(undefined)
  const descriptor = decodeDescriptor(provided.descriptor)
  return Result.map(pickSlot(descriptor, poolId), (slot) => ({
    manifest: slot.manifest,
    session: descriptor.session,
    reportsDir: descriptor.reportsDir,
    control: { ...descriptor.control, slot: slot.poolId },
    logFile: slot.logFile
  }))
}
