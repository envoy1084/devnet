/**
 * Which contract lives at an address: its ABI and a label, for decoding reverts and traces.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Abi, Address, Client } from "viem"
import { toFunctionSelector } from "viem"

/**
 * A known contract.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AbiEntry {
  readonly address: Address
  readonly abi: Abi | undefined
  readonly label: string | undefined
}

/**
 * Contracts known by address, case-insensitively.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AbiRegistry {
  readonly register: (
    entry: { readonly address: Address; readonly abi: Abi; readonly label?: string | undefined }
  ) => void
  readonly label: (entry: { readonly address: Address; readonly label: string }) => void
  readonly lookup: (address: Address) => AbiEntry | undefined
  /** Every error fragment of every registered ABI, once per selector. */
  readonly errors: () => ReadonlyArray<AbiError>
  readonly entries: () => ReadonlyArray<AbiEntry>
}

/**
 * An error fragment of an ABI.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type AbiError = Extract<Abi[number], { readonly type: "error" }>

const errorSignature = (error: AbiError) => `${error.name}(${error.inputs.map((input) => input.type).join(",")})`

/**
 * Creates an empty registry.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export function createAbiRegistry(): AbiRegistry {
  const byAddress = new Map<string, AbiEntry>()
  const set = (address: Address, update: Partial<AbiEntry>) => {
    const key = address.toLowerCase()
    const current = byAddress.get(key) ?? { address, abi: undefined, label: undefined }
    byAddress.set(key, { ...current, ...update })
  }

  return {
    register: ({ abi, address, label }) => set(address, label === undefined ? { abi } : { abi, label }),
    label: ({ address, label }) => set(address, { label }),
    lookup: (address) => byAddress.get(address.toLowerCase()),
    errors: () => {
      const bySelector = new Map<string, AbiError>()
      for (const entry of byAddress.values()) {
        for (const item of entry.abi ?? []) {
          if (item.type !== "error") continue
          const selector = toFunctionSelector(errorSignature(item))
          if (!bySelector.has(selector)) bySelector.set(selector, item)
        }
      }
      return [...bySelector.values()]
    },
    entries: () => [...byAddress.values()]
  }
}

const registries = new WeakMap<object, AbiRegistry>()

/**
 * Returns the registry of a client: its devnet transport's registry, or one kept per transport for other clients.
 *
 * @stability unstable
 * @category getters
 * @since 0.0.1
 */
export function getAbiRegistry(client: Client): AbiRegistry {
  const transport = client.transport as { readonly devnet?: { readonly registry: AbiRegistry } }
  if (transport.devnet !== undefined) return transport.devnet.registry
  let registry = registries.get(client.transport)
  if (registry === undefined) {
    registry = createAbiRegistry()
    registries.set(client.transport, registry)
  }
  return registry
}
