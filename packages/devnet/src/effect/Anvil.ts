/**
 * Starting anvil from a chain's description.
 *
 * `Anvil.Config` describes one chain: its family, hardfork, chain id, source and `AnvilOptions`. `toArgs` turns it
 * into exactly one command line, deterministic and in a fixed flag order, with devnet's defaults for flake-free
 * tests: a port anvil picks itself, one thread, an explicit hardfork, a pinned genesis time, transactions grouped
 * into one block, a zero base fee and no colour. Values the user sets win over the source's, which win over the
 * family's, which win over devnet's; a contradiction is an error naming both.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"

import type { AnvilOptions } from "./AnvilOptions.ts"
import type * as Binary from "./Binary.ts"
import type * as DevnetError from "./DevnetError.ts"
import type * as Family from "./Family.ts"
import type * as Hardfork from "./Hardfork.ts"
import * as AnvilArgs from "./internal/anvilArgs.ts"
import type * as Redaction from "./Redaction.ts"
import type * as Source from "./Source.ts"
import { Millis } from "./Units.ts"

/**
 * One chain to start with anvil.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Config {
  /** The chain's name, for logs and errors. */
  readonly chain: string
  readonly family: Family.Family.Any
  /** A hardfork of the family, an alias, or `"mainnet"`. */
  readonly hardfork: string
  /** `undefined` only for forks, which keep the upstream chain's id. */
  readonly chainId: number | undefined
  readonly source: Source.Source
  readonly options: AnvilOptions
  /** Seconds between block timestamps, or `"wall-clock"` to follow real time. */
  readonly timestampInterval: number | "wall-clock"
  /** An empty directory for this instance: anvil's working directory, its accounts file, decompressed states. */
  readonly directory: string
}

/**
 * What one anvil binary supports, read from its `--markdown-help`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Capabilities {
  readonly binary: Binary.Resolved
  /** The version, such as `"1.10.1"`. */
  readonly version: string
  /** Whether this is the version devnet's flag table was written for. */
  readonly tested: boolean
  /** The flags it accepts: its visible flags, and the table's hidden ones when it is the tested version. */
  readonly flags: ReadonlySet<string>
  /** The networks `--network` accepts; release builds have all five. */
  readonly networks: ReadonlySet<"ethereum" | "optimism" | "base" | "tempo" | "monad">
  readonly celo: boolean
  readonly table: Hardfork.Table
}

/**
 * devnet's defaults for every anvil it starts, beyond those of the chain's family.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const defaults: {
  /** The genesis time of fresh chains: 2026-01-01T00:00:00Z. */
  readonly genesisTimestamp: bigint
  /** How long automine waits to group transactions into one block. */
  readonly coalescingWindow: Millis
  readonly threads: number
  readonly host: string
} = {
  genesisTimestamp: AnvilArgs.genesisTimestamp,
  coalescingWindow: Millis(AnvilArgs.coalescingWindow),
  threads: 1,
  host: "127.0.0.1"
}

/**
 * anvil's command line for a chain, with what must happen before the start.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Args {
  /** The arguments, with fork URLs, headers and mnemonics kept `Redacted`. */
  readonly args: ReadonlyArray<string | Redacted.Redacted<string>>
  readonly env: Readonly<Record<string, string | Redacted.Redacted<string>>>
  /** The secrets to keep out of anvil's logs. */
  readonly redaction: Redaction.Redaction
  /** Files to write before the start, such as a genesis given as an object. */
  readonly files: ReadonlyArray<{ readonly path: string; readonly contents: string }>
  /** `.json.gz` states to decompress before the start; anvil reads plain JSON only. */
  readonly decompress: ReadonlyArray<{ readonly from: string; readonly to: string }>
  readonly port: { readonly _tag: "Discover" } | { readonly _tag: "Fixed"; readonly port: number }
  readonly hardfork: Hardfork.Resolved
}

/**
 * Builds anvil's command line for a chain.
 *
 * **Details**
 *
 * The flags come out in the order of devnet's flag table, so equal configs give equal command lines. Every flag is
 * checked against the binary's capabilities, so a flag a build lacks (such as `--network base` in a source build)
 * fails with `Unsupported` or `FamilyUnavailable` instead of an anvil error. `extraArgs` are appended; one that
 * sets a flag devnet already emits, in any spelling, fails with `InvalidConfig`.
 *
 * **Gotchas**
 *
 * anvil has no environment form for fork URLs and headers, so they are on its command line, which other users of
 * the machine can read with `ps`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const toArgs = (config: Config, capabilities: Capabilities): Result.Result<Args, DevnetError.DevnetError> =>
  Result.map(AnvilArgs.build(config, capabilities), (built) => ({
    args: built.args,
    env: built.env,
    redaction: built.redaction,
    files: built.files,
    decompress: built.decompress,
    port: built.port,
    hardfork: built.hardfork
  }))
