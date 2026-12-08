/**
 * The EntryPoints the dev bundler serves: their addresses, ABIs, SenderCreators and simulation contracts.
 *
 * @since 0.0.1
 */
import { type Abi, type Address, getAddress, type Hex } from "viem"
import {
  entryPoint06Abi,
  entryPoint06Address,
  entryPoint07Abi,
  entryPoint07Address,
  entryPoint08Abi,
  entryPoint08Address,
  entryPoint09Abi,
  entryPoint09Address
} from "viem/account-abstraction"

import {
  entryPoint06,
  entryPoint07,
  entryPoint08,
  entryPoint09
} from "../../../modules/internal/aa/data/entrypoints.ts"
import {
  entryPointSimulations07,
  entryPointSimulations08,
  entryPointSimulations09
} from "../../../modules/internal/aa/data/simulations.ts"

/**
 * An EntryPoint version.
 *
 * @internal
 */
export type Version = "0.6" | "0.7" | "0.8" | "0.9"

/** @internal */
export const versions: ReadonlyArray<Version> = ["0.6", "0.7", "0.8", "0.9"]

/**
 * One EntryPoint: v0.6 simulates on itself (its simulation functions revert with the result); v0.7+ are simulated by
 * replacing their code with `EntryPointSimulations` in a state override.
 *
 * @internal
 */
export interface EntryPoint {
  readonly version: Version
  readonly address: Address
  readonly abi: Abi
  readonly senderCreator: Address
  readonly simulations: { readonly abi: Abi; readonly bytecode: Hex } | undefined
}

/** @internal */
export const entryPoints: Readonly<Record<Version, EntryPoint>> = {
  "0.6": {
    version: "0.6",
    address: entryPoint06Address,
    abi: entryPoint06Abi,
    senderCreator: entryPoint06.children.senderCreator,
    simulations: undefined
  },
  "0.7": {
    version: "0.7",
    address: entryPoint07Address,
    abi: entryPoint07Abi,
    senderCreator: entryPoint07.children.senderCreator,
    simulations: entryPointSimulations07 as never
  },
  "0.8": {
    version: "0.8",
    address: entryPoint08Address,
    abi: entryPoint08Abi,
    senderCreator: entryPoint08.children.senderCreator,
    simulations: entryPointSimulations08 as never
  },
  "0.9": {
    version: "0.9",
    address: entryPoint09Address,
    abi: entryPoint09Abi,
    senderCreator: entryPoint09.children.senderCreator,
    simulations: entryPointSimulations09 as never
  }
}

/**
 * The EntryPoint at an address, if the bundler knows it.
 *
 * @internal
 */
export const byAddress = (address: string): EntryPoint | undefined => {
  const checksummed = (() => {
    try {
      return getAddress(address)
    } catch {
      return undefined
    }
  })()
  return versions.map((version) => entryPoints[version]).find((entry) => getAddress(entry.address) === checksummed)
}
