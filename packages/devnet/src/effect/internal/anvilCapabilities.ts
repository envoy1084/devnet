/**
 * @since 0.0.1
 */
import * as Result from "effect/Result"
import * as SemVer from "effect/SemVer"

import type * as Anvil from "../Anvil.ts"
import type * as Binary from "../Binary.ts"
import type * as DevnetError from "../DevnetError.ts"
import * as Hardfork from "../Hardfork.ts"
import { anvilFlags } from "./anvilFlags.ts"
import * as AnvilHelp from "./anvilHelp.ts"

const networkNames = ["ethereum", "optimism", "base", "tempo", "monad"] as const

/**
 * What a binary supports, from its version and `--markdown-help`: its visible flags, plus the table's hidden flags
 * and aliases when it is the version the table was written for (other versions may lack them), the networks
 * `--network` lists, and the hardfork table for its version.
 *
 * @internal
 */
export const fromHelp = (
  binary: Binary.Resolved,
  markdown: string
): Result.Result<Anvil.Capabilities, DevnetError.DevnetError> => {
  const help = AnvilHelp.parse(markdown)
  const version = SemVer.format(binary.version)
  const tested = version === anvilFlags.version

  const flags = new Set<string>()
  for (const shown of help.flags) {
    flags.add(shown.flag)
    for (const alias of shown.aliases) flags.add(alias)
    if (shown.short !== undefined) flags.add(shown.short)
  }
  if (tested) {
    for (const entry of anvilFlags.flags) {
      if (entry.hidden) flags.add(entry.flag)
      for (const alias of entry.hiddenAliases) flags.add(alias)
    }
  }

  const listed = help.flags.find((shown) => shown.flag === "--network")?.values ?? []
  const networks = new Set(networkNames.filter((name) => listed.includes(name)))

  return Result.map(Hardfork.tableFor(binary.version), ({ table }) => ({
    binary,
    version,
    tested,
    flags,
    networks,
    celo: flags.has("--celo"),
    table
  }))
}
