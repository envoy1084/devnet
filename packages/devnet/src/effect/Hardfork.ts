/**
 * Hardforks per chain family, as anvil names them.
 *
 * Every family has its own hardfork names (`prague` on Ethereum, `karst` on OP Stack, `T13` on Tempo), and anvil
 * picks a default that changes between releases when no hardfork is given. devnet always passes one: a name of the
 * chain's family, an alias such as `pectra`, or `"mainnet"`, which a table versioned with anvil resolves to the fork
 * the network's main chain runs. `latest` is rejected, as anvil does.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Result from "effect/Result"
import * as SemVer from "effect/SemVer"

import * as DevnetError from "./DevnetError.ts"
import { v1_10 } from "./internal/hardforkTables.ts"

/**
 * Ethereum hardforks, as anvil parses them.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Ethereum =
  | "frontier"
  | "homestead"
  | "dao"
  | "tangerine"
  | "spuriousdragon"
  | "byzantium"
  | "constantinople"
  | "petersburg"
  | "istanbul"
  | "muirglacier"
  | "berlin"
  | "london"
  | "arrowglacier"
  | "grayglacier"
  | "paris"
  | "shanghai"
  | "cancun"
  | "prague"
  | "osaka"
  | "bpo1"
  | "bpo2"
  | "bpo3"
  | "bpo4"
  | "bpo5"
  | "amsterdam"

/**
 * Common names of Ethereum hardforks: `merge` is `paris`, `pectra` is `prague`, and so on.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type EthereumAlias = "merge" | "shapella" | "dencun" | "pectra" | "fusaka" | "glamsterdam"

/**
 * OP Stack hardforks.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type OpStack =
  | "bedrock"
  | "regolith"
  | "canyon"
  | "ecotone"
  | "fjord"
  | "granite"
  | "holocene"
  | "isthmus"
  | "jovian"
  | "karst"
  | "lagoon"

/**
 * Base upgrades.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Base =
  | "bedrock"
  | "regolith"
  | "canyon"
  | "delta"
  | "ecotone"
  | "fjord"
  | "granite"
  | "holocene"
  | "pectrablobschedule"
  | "isthmus"
  | "jovian"
  | "azul"
  | "beryl"
  | "cobalt"
  | "denim"
  | "everest"
  | "zenith"

/**
 * Tempo hardforks.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Tempo =
  | "genesis"
  | "T0"
  | "T1"
  | "T1A"
  | "T1B"
  | "T1C"
  | "T2"
  | "T3"
  | "T4"
  | "T5"
  | "T6"
  | "T7"
  | "T8"
  | "T9"
  | "T10"
  | "T11"
  | "T12"
  | "T13"
  | "T14"
  | "T15"

/**
 * Monad hardforks.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Monad = "MonadEight" | "MonadNine" | "MonadTen" | "MonadNext"

/**
 * What a chain accepts as its hardfork: one of its family's names or aliases, or `"mainnet"`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Input<Names extends string, Aliases extends string = never> = Names | Aliases | "mainnet"

/**
 * The hardfork namespaces of anvil's `--hardfork <namespace>:<name>`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Namespace = "ethereum" | "optimism" | "base" | "tempo" | "monad"

/**
 * The hardforks one anvil minor version knows, per namespace.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Table {
  /** The anvil minor version, such as `"1.10"`. */
  readonly anvil: string
  readonly families: {
    readonly [N in Namespace]: {
      readonly names: ReadonlyArray<string>
      /** The fork the network's main chain runs. */
      readonly mainnet: string
      /** The fork anvil picks when none is given. */
      readonly anvilDefault: string
      /** Forks that are not scheduled on the main chain yet. */
      readonly experimental: ReadonlyArray<string>
      readonly aliases: Readonly<Record<string, string>>
    }
  }
}

/**
 * A hardfork resolved for one anvil version.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Resolved {
  readonly namespace: Namespace
  /** The canonical name, such as `"bpo2"` or `"T13"`. */
  readonly name: string
  /** The `--hardfork` value, such as `"ethereum:bpo2"`. */
  readonly flag: string
  /** What was asked for, such as `"mainnet"` or `"pectra"`. */
  readonly requested: string
  readonly experimental: boolean
  /** The anvil minor version of the table, such as `"1.10"`. */
  readonly table: string
}

/**
 * Every hardfork table devnet ships, newest last.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const tables: ReadonlyArray<Table> = [v1_10]

const oldestSupported = Result.getOrThrow(SemVer.parse("1.10.0"))

/**
 * Returns the table for an anvil version: its own minor version's table, or the newest table for a newer anvil
 * (`exact: false`). Versions older than 1.10 fail with `VersionUnsupported`.
 *
 * @stability unstable
 * @category getters
 * @since 0.0.1
 */
export const tableFor = (
  version: SemVer.SemVer
): Result.Result<{ readonly table: Table; readonly exact: boolean }, DevnetError.DevnetError> => {
  if (SemVer.Order(version, oldestSupported) < 0) {
    return Result.fail(
      new DevnetError.DevnetError({
        module: "Hardfork",
        method: "tableFor",
        reason: new DevnetError.VersionUnsupported({
          binary: "anvil",
          version: SemVer.format(version),
          required: ">=1.10.0",
          hint: "install it with: foundryup --install v1.10.1"
        })
      })
    )
  }
  const minor = `${version.major}.${version.minor}`
  const exact = tables.find((table) => table.anvil === minor)
  return Result.succeed(exact === undefined ? { table: tables.at(-1)!, exact: false } : { table: exact, exact: true })
}

/**
 * Returns the hardfork names of a namespace, oldest first.
 *
 * @stability unstable
 * @category getters
 * @since 0.0.1
 */
export const names = (namespace: Namespace, table: Table = tables.at(-1)!): ReadonlyArray<string> =>
  table.families[namespace].names

/**
 * Resolves what a chain asked for (a name in any letter case, an alias, or `"mainnet"`) to a hardfork of its
 * namespace and the `--hardfork` value anvil takes.
 *
 * **Details**
 *
 * The name part of the flag is lowercased, as anvil parses it. `latest`, an unknown name, or a name of another
 * family fails with `InvalidConfig`, listing the valid names.
 *
 * **Example** (Resolving "mainnet" and an alias)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { Hardfork } from "devnet/effect"
 *
 * const table = Hardfork.tables[0]!
 * const mainnet = Hardfork.resolve({ namespace: "ethereum", input: "mainnet", table })
 * const pectra = Hardfork.resolve({ namespace: "ethereum", input: "pectra", table })
 *
 * Result.map(mainnet, (fork) => fork.flag) // => Result.succeed("ethereum:bpo2")
 * Result.map(pectra, (fork) => fork.name) // => Result.succeed("prague")
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const resolve = (options: {
  readonly namespace: Namespace
  readonly input: string
  readonly table: Table
}): Result.Result<Resolved, DevnetError.DevnetError> => {
  const { input, namespace, table } = options
  const family = table.families[namespace]
  const lowered = input.toLowerCase()
  const wanted = lowered === "mainnet" ? family.mainnet : family.aliases[lowered] ?? input
  const name = family.names.find((candidate) => candidate.toLowerCase() === wanted.toLowerCase())

  if (name === undefined) {
    const hint = lowered === "latest"
      ? `anvil rejects "latest"; use "mainnet" (${family.mainnet} in anvil ${table.anvil}) or a name`
      : `use one of ${family.names.join(", ")}, or "mainnet"`
    return Result.fail(
      new DevnetError.DevnetError({
        module: "Hardfork",
        method: "resolve",
        reason: new DevnetError.InvalidConfig({
          path: "hardfork",
          description: `"${input}" is not ${
            /^[aeiou]/i.test(namespace) ? "an" : "a"
          } ${namespace} hardfork in anvil ${table.anvil}; ${hint}`
        })
      })
    )
  }

  return Result.succeed({
    namespace,
    name,
    flag: `${namespace}:${name.toLowerCase()}`,
    requested: input,
    experimental: family.experimental.includes(name),
    table: table.anvil
  })
}
