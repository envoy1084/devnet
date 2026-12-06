/**
 * @since 0.0.1
 */

// No runtime imports: `node scripts/bin.ts anvil-flags` loads this file directly.

/**
 * One flag as `anvil --markdown-help` lists it.
 *
 * @internal
 */
export interface HelpFlag {
  readonly flag: `--${string}`
  readonly short: `-${string}` | undefined
  readonly aliases: ReadonlyArray<`--${string}`>
  readonly heading: string
  readonly values: ReadonlyArray<string> | undefined
  readonly default: string | undefined
}

/**
 * What `anvil --markdown-help` says about the main command.
 *
 * @internal
 */
export interface Help {
  /** The first word of the version line, such as `1.10.1`. */
  readonly version: string | undefined
  readonly flags: ReadonlyArray<HelpFlag>
}

const headingLine = /^#{6} \*\*(.+):\*\*$/
const flagLine = /^\* (`[^`]+`(?:, `[^`]+`)*)(?: \[alias: ([^\]]+)\])?(?: —|$)/
const valuesLine = /^\s+Possible values: (.+)$/
const valueItem = /^\s+- `([^`]+)`:?/
const defaultLine = /^\s+Default value: `([^`]*)`/
const versionLine = /^\*\*Version:\*\* `(\S+)/

const backticked = (text: string) => Array.from(text.matchAll(/`([^`]+)`/g), (match) => match[1]!)

/**
 * Parses the main command's flags from `anvil --markdown-help`: headings, short forms, visible aliases, possible
 * values (inline or as a list) and default values. Subcommands and their arguments are ignored.
 *
 * @internal
 */
export const parse = (markdown: string): Help => {
  const flags: Array<{
    flag: `--${string}`
    short: `-${string}` | undefined
    aliases: Array<`--${string}`>
    heading: string
    values: Array<string> | undefined
    default: string | undefined
  }> = []
  let version: string | undefined
  let heading = ""
  let inMain = false

  for (const line of markdown.split("\n")) {
    if (line === "## `anvil`") {
      inMain = true
      continue
    }
    if (line.startsWith("## ")) {
      inMain = false
      continue
    }
    version ??= versionLine.exec(line)?.[1]
    if (!inMain) continue

    const headingMatch = headingLine.exec(line)
    if (headingMatch !== null) {
      heading = headingMatch[1]!
      continue
    }
    const flagMatch = flagLine.exec(line)
    if (flagMatch !== null && heading !== "Subcommands") {
      const names = backticked(flagMatch[1]!).map((name) => name.split(" ")[0]!)
      const long = names.find((name) => name.startsWith("--"))
      if (long === undefined) continue
      const short = names.find((name) => /^-[^-]/.test(name))
      flags.push({
        flag: long as `--${string}`,
        short: short as `-${string}` | undefined,
        aliases: flagMatch[2] === undefined ? [] : backticked(flagMatch[2]).map((alias) => `--${alias}` as const),
        heading,
        values: undefined,
        default: undefined
      })
      continue
    }

    const current = flags.at(-1)
    if (current === undefined) continue
    const valuesMatch = valuesLine.exec(line)
    if (valuesMatch !== null) {
      current.values = backticked(valuesMatch[1]!)
      continue
    }
    const itemMatch = valueItem.exec(line)
    if (itemMatch !== null) {
      current.values = [...(current.values ?? []), itemMatch[1]!]
      continue
    }
    const defaultMatch = defaultLine.exec(line)
    if (defaultMatch !== null) current.default = defaultMatch[1]
  }

  return { version, flags }
}
