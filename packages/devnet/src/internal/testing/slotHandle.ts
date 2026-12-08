/**
 * A slot's devnet as a worker sees it: the attached handle, with isolation done by the process that owns the slot.
 *
 * @since 0.0.1
 */
import type { SnapshotValue } from "../../effect/internal/snapshotStore.ts"
import { callControl } from "./control.ts"

/**
 * A slot's control channel and number.
 *
 * @internal
 */
export interface SlotControl {
  readonly url: string
  readonly token: string
  readonly slot: number
}

const missing = (error: unknown) => error instanceof Error && error.message.includes("no snapshot")

/**
 * Snapshots the slot and returns what reverts to the snapshot and releases it. When the test reset the slot to its
 * baseline meanwhile (which drops every snapshot), reverting resets again: with isolation, every test starts at
 * the baseline.
 *
 * @internal
 */
export const snapshotSlot = async (control: SlotControl): Promise<() => Promise<void>> => {
  const { id } = await callControl(control, "devnet_snapshot", { slot: control.slot })
  return async () => {
    await callControl(control, "devnet_revert", { slot: control.slot, id, release: true }).catch(async (error) => {
      if (!missing(error)) throw error
      await callControl(control, "devnet_baseline", { slot: control.slot })
    })
  }
}

const snapshotValue = (devnet: string, id: string): SnapshotValue => ({
  _tag: "Snapshot",
  id,
  devnet,
  generation: 0,
  participants: []
})

/**
 * The handle with `snapshot`, `revert`, `reset` and `isolate` sent to the control channel; everything else is the
 * attached handle's.
 *
 * @internal
 */
export const slotHandle = <H extends object>(handle: H, control: SlotControl): H => {
  const devnet = (handle as { readonly id?: string }).id ?? "devnet"
  const snapshot = async () =>
    snapshotValue(devnet, (await callControl(control, "devnet_snapshot", { slot: control.slot })).id)
  const revert = async (value: SnapshotValue) =>
    void await callControl(control, "devnet_revert", { slot: control.slot, id: value.id })
  const members: Record<string, unknown> = {
    snapshot,
    revert,
    reset: async () => void await callControl(control, "devnet_baseline", { slot: control.slot }),
    isolate: async () => {
      const taken = await snapshot()
      return {
        snapshot: taken,
        revert: () => revert(taken),
        [Symbol.asyncDispose]: () =>
          callControl(control, "devnet_revert", { slot: control.slot, id: taken.id, release: true }).then(() =>
            undefined
          )
      }
    }
  }
  return new Proxy(handle, {
    get(target, key) {
      if (typeof key === "string" && key in members) return members[key]
      // The handle's methods and getters read their state through `this`, which must stay the handle itself.
      const value = Reflect.get(target, key, target)
      return typeof value === "function" ? value.bind(target) : value
    }
  })
}
