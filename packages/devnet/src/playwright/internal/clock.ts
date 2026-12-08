/**
 * The browser clock in step with chain time: each test's context installs Playwright's clock at the chain's time
 * before its first navigation, and every move of the devnet clock (`advance`, `warp`, `revert`, `reset`) moves the
 * browser clock of every registered context after it. Forward moves fast-forward (due timers fire once, so polling
 * notices); backward moves set the system time.
 *
 * @since 0.0.1
 */
import type { BrowserContext } from "@playwright/test"

interface Target {
  readonly context: BrowserContext
  /** The browser time last set, and the wall time it was set at: browser time flows in real time after that. */
  setAt: number
  wallAt: number
}

/**
 * The browser clocks of a worker's live contexts.
 *
 * @internal
 */
export interface ClockSync {
  readonly register: (context: BrowserContext, chainSeconds: bigint) => Promise<() => void>
  readonly sync: (chainSeconds: bigint) => Promise<void>
}

/**
 * Creates the registry of a worker's browser clocks.
 *
 * @internal
 */
export const makeClockSync = (): ClockSync => {
  const targets = new Set<Target>()
  return {
    register: async (context, chainSeconds) => {
      const time = Number(chainSeconds) * 1000
      await context.clock.install({ time })
      const target: Target = { context, setAt: time, wallAt: Date.now() }
      targets.add(target)
      return () => void targets.delete(target)
    },
    sync: async (chainSeconds) => {
      const time = Number(chainSeconds) * 1000
      for (const target of targets) {
        const browserNow = target.setAt + (Date.now() - target.wallAt)
        if (time > browserNow) await target.context.clock.fastForward(time - browserNow)
        else await target.context.clock.setSystemTime(time)
        target.setAt = time
        target.wallAt = Date.now()
      }
    }
  }
}

interface ClockedHandle {
  readonly clock: {
    readonly now: () => Promise<bigint>
    readonly advance: (...args: Array<never>) => Promise<bigint>
    readonly warp: (...args: Array<never>) => Promise<void>
  }
}

/**
 * The handle with `clock.advance`, `clock.warp`, `revert` and `reset` followed by a sync of every browser clock.
 *
 * @internal
 */
export const syncedHandle = <H extends object>(handle: H, clocks: ClockSync): H => {
  const target = handle as unknown as ClockedHandle
  const after = <F extends (...args: Array<never>) => Promise<unknown>>(call: F): F =>
    (async (...args: Parameters<F>) => {
      const result = await call(...args)
      await clocks.sync(await target.clock.now())
      return result
    }) as F
  const clock = new Proxy(target.clock, {
    get(base, key) {
      const value = Reflect.get(base, key, base)
      if (typeof value !== "function") return value
      const bound = value.bind(base)
      return key === "advance" || key === "warp" ? after(bound) : bound
    }
  })
  return new Proxy(handle, {
    get(base, key) {
      if (key === "clock") return clock
      const value = Reflect.get(base, key, base)
      if (typeof value !== "function") return value
      const bound = value.bind(base)
      return key === "revert" || key === "reset" ? after(bound) : bound
    }
  })
}
