/**
 * @since 0.0.1
 */
import { type FacadeState, stop } from "./runtime.ts"

const live = new Set<FacadeState>()
const signals = ["SIGINT", "SIGTERM"] as const
let handling = false

const onSignal = (signal: NodeJS.Signals) => {
  if (handling) {
    // A second signal during cleanup: give up on it and exit now, as the user asked twice.
    removeListeners()
    process.kill(process.pid, signal)
    return
  }
  handling = true
  void Promise.allSettled([...live].map(stop)).then(() => {
    removeListeners()
    // Re-raised with no listener left, so the process exits as the signal says (130 for SIGINT).
    process.kill(process.pid, signal)
  })
}

const removeListeners = () => {
  for (const signal of signals) process.off(signal, onSignal)
}

/**
 * Stops the handle when the process gets SIGINT or SIGTERM, then lets the signal end the process. The listeners
 * exist only while some handle is registered, so a process with no live devnet keeps Node's default behaviour.
 *
 * @internal
 */
export const register = (state: FacadeState): void => {
  if (live.size === 0) { for (const signal of signals) process.on(signal, onSignal) }
  live.add(state)
  state.onStopped.push(() => {
    live.delete(state)
    if (live.size === 0 && !handling) removeListeners()
  })
}
