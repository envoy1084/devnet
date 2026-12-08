import { appendFileSync } from "node:fs"
import { inject, test } from "vitest"

export const recordSlot = (file: string) =>
  test(`records the slot of ${file}`, () => {
    const descriptor = inject("devnet:descriptor")
    appendFileSync(
      process.env.DEVNET_FIXTURE_OUT!,
      JSON.stringify({
        file,
        poolId: process.env.VITEST_POOL_ID,
        user: inject("fixture:user" as never),
        slots: descriptor.slots.length,
        rpcUrls: descriptor.slots.map((slot) => slot.manifest.chains.l1!.rpcUrl)
      }) + "\n"
    )
  })
