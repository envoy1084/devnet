import { assert, describe, it } from "@effect/vitest"
import { defineDevnet, ethereum } from "devnet"
import { attachWorker } from "devnet/playwright/internal/attach"
import { startHost } from "devnet/playwright/internal/host"
import * as Fs from "node:fs"
import * as Os from "node:os"
import * as Path from "node:path"
import { parseEther } from "viem"

const config = defineDevnet({ id: "playwright-attach", chains: { l1: ethereum() } })
const marker = "0x00000000000000000000000000000000000dead1" as const

interface Handle {
  readonly reset: () => Promise<void>
  readonly stop: () => Promise<void>
  readonly l1: {
    readonly setBalance: (parameters: { readonly address: `0x${string}`; readonly value: bigint }) => Promise<void>
    readonly client: { readonly getBalance: (parameters: { readonly address: `0x${string}` }) => Promise<bigint> }
  }
}

describe("worker attach", () => {
  it("attaches by parallelIndex and starts a restarted worker from the baseline", async () => {
    const logsDir = Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-playwright-"))
    const teardown = await startHost(config, { slots: 1, logsDir, startupTimeout: 60_000 })
    try {
      const first = await attachWorker<Handle>(config, 0)
      assert.isDefined(first.control)
      await first.handle.l1.setBalance({ address: marker, value: parseEther("1") })
      await first.handle.stop()

      // The worker that replaces a failed one gets the same parallelIndex, and the slot as the failed test left it.
      const restarted = await attachWorker<Handle>(config, 0)
      assert.strictEqual(await restarted.handle.l1.client.getBalance({ address: marker }), BigInt(0))
      assert.strictEqual(restarted.session, first.session)
      await restarted.handle.stop()

      const missing = await attachWorker<Handle>(config, 1).catch((error: unknown) => error)
      assert.include(String(missing), "set workers to at most 1")
    } finally {
      await teardown()
      Fs.rmSync(logsDir, { recursive: true, force: true })
    }
    assert.isUndefined(process.env.DEVNET_PLAYWRIGHT_DESCRIPTOR)
  })
})
