/**
 * A Playwright worker's devnet: the slot of its `parallelIndex` from the global setup's descriptor, attached and
 * reset to the baseline, or a devnet of the worker's own when there is no global setup.
 *
 * @since 0.0.1
 */
import * as Crypto from "node:crypto"
import * as Fs from "node:fs"

import type * as Devnet from "../../effect/Devnet.ts"
import * as DevnetError from "../../effect/DevnetError.ts"
import { decodeDescriptor } from "../../internal/testing/descriptor.ts"
import { type SlotControl, slotIsolation } from "../../internal/testing/slotHandle.ts"
import { createDevnet } from "../../promise/createDevnet.ts"
import { attachWithIsolation } from "../../promise/internal/attach.ts"
import { descriptorVariable } from "./host.ts"

/**
 * A worker's devnet, the run's session id, and (for a slot) its control channel and log file.
 *
 * @internal
 */
export interface AttachedWorker<H> {
  readonly handle: H
  readonly session: string
  readonly control: SlotControl | undefined
  readonly logFile: string | undefined
}

/**
 * Attaches the worker with `parallelIndex` to its slot, and resets the slot: a worker restarted after a failure keeps
 * its `parallelIndex`, and with it whatever the failed test left.
 *
 * @internal
 */
export const attachWorker = async <H extends { readonly reset: () => Promise<void> }>(
  config: Devnet.Devnet.Any,
  parallelIndex: number
): Promise<AttachedWorker<H>> => {
  const file = process.env[descriptorVariable]
  if (file === undefined) {
    // No global setup: the worker starts a devnet of its own (slower; its processes live in the worker).
    const handle = await createDevnet(config as never, { handleSignals: false })
    return { handle: handle as unknown as H, session: Crypto.randomUUID(), control: undefined, logFile: undefined }
  }
  const descriptor = decodeDescriptor(JSON.parse(Fs.readFileSync(file, "utf8")))
  const slot = descriptor.slots[parallelIndex]
  if (slot === undefined) {
    throw new DevnetError.DevnetError({
      module: "playwright",
      method: "devnetTest",
      reason: new DevnetError.Unsupported({
        capability: `a worker with parallelIndex ${parallelIndex}`,
        engine: `a run with ${descriptor.slots.length} devnet slot(s); set workers to at most ` +
          `${descriptor.slots.length}, or raise the global setup's instances`
      })
    })
  }
  const control = { ...descriptor.control, slot: slot.poolId }
  // Snapshots, reverts and resets (devnet-wide and per chain) go to the process that owns the slot.
  const handle = await attachWithIsolation(config, slot.manifest, {
    isolation: slotIsolation(control, config.identifier)
  }) as unknown as H
  await handle.reset()
  return { handle, session: descriptor.session, control, logFile: slot.logFile }
}
