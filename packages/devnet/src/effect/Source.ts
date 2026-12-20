/**
 * Where a chain's state starts from.
 *
 * A chain starts `empty` (a fresh genesis at a pinned time), from a `genesis` file, from a saved `state`, or by
 * forking a live chain with `fork`, optionally with a saved state loaded on top. Fork URLs and headers usually
 * hold API keys, so a source keeps them `Redacted` and prints only their hosts.
 *
 * @stability unstable
 * @since 0.0.1
 */
import { dual } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Redacted from "effect/Redacted"
import type { Hex } from "viem"

import type { ForkOptions } from "./AnvilOptions.ts"
import * as Redaction from "./Redaction.ts"
import type { Seconds } from "./Units.ts"

const TypeId = "~devnet/effect/Source"

interface Base extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
}

/**
 * A fresh chain from anvil's genesis, at `timestamp` (devnet pins one by default) and block `number`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Empty extends Base {
  readonly _tag: "Empty"
  readonly timestamp: bigint | undefined
  readonly number: bigint | undefined
}

/**
 * A chain from a genesis file, or from a genesis object devnet writes to a file.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Genesis extends Base {
  readonly _tag: "Genesis"
  readonly genesis: { readonly path: string } | { readonly json: unknown }
}

/**
 * A chain from a saved state. `load` only loads it; `loadAndDump` also writes it back on exit; an interval also
 * writes it periodically. A `.json.gz` file is decompressed first.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface State extends Base {
  readonly _tag: "State"
  readonly path: string
  readonly persist: "load" | "loadAndDump" | { readonly interval: Seconds }
}

/**
 * A fork of a live chain, with a saved state loaded on top when `state` is set.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Fork extends Base {
  readonly _tag: "Fork"
  /** URLs as `Redacted`, used round-robin. */
  readonly urls: ReadonlyArray<Redacted.Redacted<string>>
  readonly blockNumber: bigint | undefined
  readonly transactionHash: Hex | undefined
  readonly chainId: number | undefined
  readonly headers: Readonly<Record<string, Redacted.Redacted<string>>>
  /** The other fork options, such as `timeout` and `rateLimit`. */
  readonly options: Omit<ForkOptions, "url" | "headers" | "blockNumber" | "transactionHash" | "chainId">
  readonly state: State | undefined
}

/**
 * Where a chain's state starts from.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Source = Empty | Genesis | State | Fork

/**
 * Checks whether a value is a `Source`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isSource = (u: unknown): u is Source => Predicate.hasProperty(u, TypeId)

/**
 * Checks whether a source forks a live chain.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isFork = (u: unknown): u is Fork => isSource(u) && u._tag === "Fork"

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  toJSON(this: Source) {
    switch (this._tag) {
      case "Empty":
        return { _id: "Source", _tag: "Empty", timestamp: this.timestamp, number: this.number }
      case "Genesis":
        return { _id: "Source", _tag: "Genesis", path: "path" in this.genesis ? this.genesis.path : "<json>" }
      case "State":
        return { _id: "Source", _tag: "State", path: this.path, persist: this.persist }
      case "Fork":
        return {
          _id: "Source",
          _tag: "Fork",
          urls: this.urls.map(Redaction.url),
          blockNumber: this.blockNumber,
          transactionHash: this.transactionHash,
          headers: Object.keys(this.headers),
          state: this.state?.path
        }
    }
  }
}

const make = <S extends Source>(
  fields: Omit<S, typeof TypeId | keyof Pipeable.Pipeable | keyof Inspectable.Inspectable>
): S => Object.assign(Object.create(Proto), fields)

const redacted = (value: string | Redacted.Redacted<string>) =>
  Redacted.isRedacted(value) ? value : Redacted.make(value)

/**
 * Creates a source that starts a fresh chain.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const empty = (
  options?: { readonly timestamp?: bigint | undefined; readonly number?: bigint | undefined }
): Empty => make<Empty>({ _tag: "Empty", timestamp: options?.timestamp, number: options?.number })

/**
 * Creates a source that starts from a genesis file, or from a genesis object written to a file.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const genesis = (genesis: { readonly path: string } | { readonly json: unknown }): Genesis =>
  make<Genesis>({ _tag: "Genesis", genesis })

/**
 * Creates a source that starts from a saved state, loading it only unless `persist` says otherwise.
 *
 * **Gotchas**
 *
 * The chain keeps the state's head, its block number and timestamp: `genesisTimestamp`, on the devnet or in
 * `anvil.chain`, does not apply. For another time, write the state again at that time, or move the clock after the
 * start.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const state = (
  path: string,
  options?: { readonly persist?: "load" | "loadAndDump" | { readonly interval: Seconds } | undefined }
): State => make<State>({ _tag: "State", path, persist: options?.persist ?? "load" })

/**
 * Creates a source that forks a live chain: at a block, after a transaction, or at the latest block; with a
 * saved state loaded on top when `state` is set.
 *
 * **Details**
 *
 * URLs and header values become `Redacted`; devnet passes them to anvil and redacts them from its output.
 *
 * **Example** (Printing a fork without its key)
 *
 * ```ts import.meta.vitest
 * import { Source } from "devnet/effect"
 *
 * const source = Source.fork({ url: "https://eth-mainnet.g.alchemy.com/v2/KEY0123456789", blockNumber: BigInt(1) })
 * source.toJSON().urls // => ["https://eth-mainnet.g.alchemy.com"]
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const fork = (options: ForkOptions & { readonly state?: State | string | undefined }): Fork => {
  const { blockNumber, chainId, headers, state: stateOption, transactionHash, url, ...rest } = options
  const urls = (Array.isArray(url) ? url : [url]) as ReadonlyArray<string | Redacted.Redacted<string>>
  return make<Fork>({
    _tag: "Fork",
    urls: urls.map(redacted),
    blockNumber,
    transactionHash,
    chainId,
    headers: Object.fromEntries(Object.entries(headers ?? {}).map(([name, value]) => [name, redacted(value)])),
    options: rest,
    state: Predicate.isString(stateOption) ? state(stateOption) : stateOption
  })
}

/**
 * Handles each kind of source.
 *
 * @stability unstable
 * @category pattern matching
 * @since 0.0.1
 */
export const match: {
  <A>(cases: {
    readonly onEmpty: (source: Empty) => A
    readonly onGenesis: (source: Genesis) => A
    readonly onState: (source: State) => A
    readonly onFork: (source: Fork) => A
  }): (self: Source) => A
  <A>(self: Source, cases: {
    readonly onEmpty: (source: Empty) => A
    readonly onGenesis: (source: Genesis) => A
    readonly onState: (source: State) => A
    readonly onFork: (source: Fork) => A
  }): A
} = dual(2, <A>(self: Source, cases: {
  readonly onEmpty: (source: Empty) => A
  readonly onGenesis: (source: Genesis) => A
  readonly onState: (source: State) => A
  readonly onFork: (source: Fork) => A
}): A => {
  switch (self._tag) {
    case "Empty":
      return cases.onEmpty(self)
    case "Genesis":
      return cases.onGenesis(self)
    case "State":
      return cases.onState(self)
    case "Fork":
      return cases.onFork(self)
  }
})
