/**
 * The test wallet's page side: a self-contained function Playwright serializes into every frame before the page's
 * own scripts. It defines an EIP-1193 provider that calls the Node-side wallet through a binding, announces it with
 * EIP-6963 (again on every `eip6963:requestProvider`), optionally sets `window.ethereum`, and receives provider events
 * through a non-enumerable sink the Node side calls.
 *
 * @since 0.0.1
 */

/**
 * What the page script needs: the binding's name, the EIP-6963 info, and where to announce.
 *
 * @internal
 */
export interface ProviderArg {
  readonly binding: string
  readonly sink: string
  readonly info: { readonly uuid: string; readonly name: string; readonly icon: string; readonly rdns: string }
  readonly eip6963: boolean
  readonly windowEthereum: boolean
}

/**
 * Installs the provider in the current window. Self-contained: it uses only `window`, `arg` and globals, because
 * Playwright sends its source text, not its closure.
 *
 * @internal
 */
export const installProvider = (arg: ProviderArg): void => {
  const target = window as unknown as Record<string, unknown>
  const listeners = new Map<string, Set<(payload: unknown) => void>>()
  const call = target[arg.binding] as (request: { method: string; params?: unknown }) => Promise<
    { result: unknown } | { error: { code: number; message: string; data?: unknown } }
  >
  const provider = {
    isDevnet: true,
    request: async (request: { method: string; params?: unknown }) => {
      const envelope = await call({ method: request.method, params: request.params })
      if ("error" in envelope) {
        const error = new Error(envelope.error.message) as Error & { code: number; data?: unknown }
        error.code = envelope.error.code
        error.data = envelope.error.data
        throw error
      }
      return envelope.result
    },
    on: (event: string, listener: (payload: unknown) => void) => {
      const set = listeners.get(event) ?? new Set()
      set.add(listener)
      listeners.set(event, set)
      return provider
    },
    removeListener: (event: string, listener: (payload: unknown) => void) => {
      listeners.get(event)?.delete(listener)
      return provider
    }
  }
  Object.defineProperty(target, arg.sink, {
    value: (event: string, payload: unknown) => {
      for (const listener of listeners.get(event) ?? []) listener(payload)
    },
    enumerable: false
  })
  if (arg.eip6963) {
    const detail = Object.freeze({ info: Object.freeze({ ...arg.info }), provider })
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }))
    window.addEventListener("eip6963:requestProvider", announce)
    announce()
  }
  if (arg.windowEthereum) {
    Object.defineProperty(target, "ethereum", { value: provider, configurable: true, writable: true })
    window.dispatchEvent(new Event("ethereum#initialized"))
  }
}
