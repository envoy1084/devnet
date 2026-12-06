import { Console, Effect, Path } from "effect"
import { Command, Flag } from "effect/cli"
import { pathToFileURL } from "node:url"

import type * as AnvilFlags from "../../packages/devnet/src/effect/internal/anvilFlags.ts"
import type * as AnvilHelp from "../../packages/devnet/src/effect/internal/anvilHelp.ts"
import { CheckFailed } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

type Table = typeof AnvilFlags.anvilFlags

const same = (a: ReadonlyArray<string> | undefined, b: ReadonlyArray<string> | undefined) =>
  JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...(b ?? [])].sort())

const list = (values: ReadonlyArray<string> | undefined) => values === undefined ? "none" : values.join(", ")

/**
 * Compares the flag table with `anvil --markdown-help`: version, every visible flag (heading, short form, visible
 * aliases, possible values, default value), and flags only one side has. One problem per line.
 */
export const compare = (table: Table, help: AnvilHelp.Help): ReadonlyArray<string> => {
  const problems: Array<string> = []
  if (help.version !== table.version) {
    problems.push(`version: the table is for anvil ${table.version}, the binary is ${help.version ?? "unknown"}`)
  }

  const visible = table.flags.filter((entry) => !entry.hidden)
  const inHelp = new Map(help.flags.map((entry) => [entry.flag, entry]))
  for (const entry of visible) {
    const shown = inHelp.get(entry.flag)
    if (shown === undefined) {
      problems.push(`${entry.flag}: in the table, not in anvil --markdown-help`)
      continue
    }
    if (shown.heading !== entry.heading) {
      problems.push(`${entry.flag}: heading is "${shown.heading}", the table says "${entry.heading}"`)
    }
    if (shown.short !== entry.short) {
      problems.push(`${entry.flag}: short form is ${shown.short ?? "none"}, the table says ${entry.short ?? "none"}`)
    }
    if (!same(shown.aliases, entry.aliases)) {
      problems.push(`${entry.flag}: aliases are ${list(shown.aliases)}, the table says ${list(entry.aliases)}`)
    }
    if (!same(shown.values, entry.values)) {
      problems.push(`${entry.flag}: possible values are ${list(shown.values)}, the table says ${list(entry.values)}`)
    }
    if (shown.default !== entry.default) {
      problems.push(
        `${entry.flag}: default value is ${shown.default ?? "none"}, the table says ${entry.default ?? "none"}`
      )
    }
  }

  const tabled = new Set(table.flags.map((entry) => entry.flag))
  for (const shown of help.flags) {
    if (!tabled.has(shown.flag)) problems.push(`${shown.flag}: in anvil --markdown-help, not in the table`)
  }
  return problems
}

/** Prints draft table entries for the flags the help lists and the table lacks; `field` must be filled in. */
export const draft = (table: Table, help: AnvilHelp.Help): string => {
  const tabled = new Set(table.flags.map((entry) => entry.flag))
  return help.flags
    .filter((shown) => !tabled.has(shown.flag))
    .map((shown) => {
      const overrides = [
        shown.short === undefined ? undefined : `short: "${shown.short}"`,
        shown.aliases.length === 0 ? undefined : `aliases: [${shown.aliases.map((alias) => `"${alias}"`).join(", ")}]`,
        shown.values === undefined ? undefined : `values: [${shown.values.map((value) => `"${value}"`).join(", ")}]`,
        shown.default === undefined ? undefined : `default: "${shown.default}"`
      ].filter((part) => part !== undefined)
      const options = overrides.length === 0 ? "" : `, { ${overrides.join(", ")} }`
      return `flag("${shown.flag}", "TODO.field", "${shown.heading}", "value"${options}),`
    })
    .join("\n")
}

// The table and parser are package sources; they have no runtime imports, so they load as they are.
const load = <A>(path: string) => Effect.promise(() => import(pathToFileURL(path).href) as Promise<A>)

/** Loads the flag table and the help parser from the devnet package under `root`. */
export const sources = Effect.fnUntraced(function*(root: string) {
  const path = yield* Path.Path
  const directory = path.join(root, "packages/devnet/src/effect/internal")
  const { anvilFlags } = yield* load<typeof AnvilFlags>(path.join(directory, "anvilFlags.ts"))
  const { parse } = yield* load<typeof AnvilHelp>(path.join(directory, "anvilHelp.ts"))
  return { anvilFlags, parse }
})

const run = Effect.fn("anvil-flags")(
  function*(options: { readonly draftOnly: boolean; readonly binary: string }) {
    const tools = yield* Tools
    const { anvilFlags, parse } = yield* sources(process.cwd())

    const help = parse(yield* tools.run(options.binary, ["--markdown-help"]))
    if (options.draftOnly) return yield* Console.log(draft(anvilFlags, help) || "anvil-flags: nothing to draft")

    const problems = [...compare(anvilFlags, help)]
    // Hidden flags and aliases are absent from the help; anvil accepts a known one before --help and exits 0.
    const hidden = anvilFlags.flags.flatMap((entry) => [
      ...(entry.hidden ? [{ name: entry.flag, arity: entry.arity }] : []),
      ...entry.hiddenAliases.map((name) => ({ name, arity: entry.arity }))
    ])
    for (const { arity, name } of hidden) {
      const args = arity === "value" ? [name, "1", "--help"] : [name, "--help"]
      const accepted = yield* tools.run(options.binary, args).pipe(Effect.as(true), Effect.orElseSucceed(() => false))
      if (!accepted) problems.push(`${name}: hidden in the table, but anvil does not accept it`)
    }

    if (problems.length > 0) return yield* CheckFailed.make({ check: "anvil-flags", problems })
    return yield* Console.log(`anvil-flags: ok (${anvilFlags.flags.length} flags, anvil ${anvilFlags.version})`)
  }
)

export const anvilFlags = Command.make(
  "anvil-flags",
  {
    draft: Flag.Boolean("draft").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Print table entries for flags anvil has and the table lacks, instead of checking")
    ),
    binary: Flag.String("binary").pipe(
      Flag.withDefault("anvil"),
      Flag.withDescription("The anvil binary to check (default: anvil on PATH)")
    )
  },
  ({ binary, draft: draftOnly }) => run({ binary, draftOnly })
).pipe(Command.withDescription("Check devnet's anvil flag table against anvil --markdown-help"))
