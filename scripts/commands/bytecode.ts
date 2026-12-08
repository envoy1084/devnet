import { Console, Effect, Option } from "effect"
import { Command, Flag } from "effect/cli"

import { check, fetchEntry, write } from "../bytecode/pipeline.ts"
import { SetupError } from "../errors.ts"

const run = Effect.fn("bytecode")(function*(options: {
  readonly check: boolean
  readonly fetch: Option.Option<string>
  readonly rpcUrl: Option.Option<string>
}) {
  const root = process.cwd()
  if (Option.isSome(options.fetch)) {
    if (Option.isNone(options.rpcUrl)) return yield* SetupError.make({ message: "bytecode: --fetch needs --rpc-url" })
    const fetched = yield* fetchEntry(root, options.fetch.value, options.rpcUrl.value)
    return yield* Console.log(
      `bytecode: ${options.fetch.value} fetched at block ${fetched.blockNumber} (${fetched.bytes} bytes, ${fetched.codeHash})`
    )
  }
  if (options.check) return yield* Console.log(`bytecode: ok (${yield* check(root)} generated files)`)
  const written = yield* write(root)
  return yield* Console.log(written.length === 0 ? "bytecode: up to date" : `bytecode: wrote ${written.join(", ")}`)
})

export const bytecode = Command.make(
  "bytecode",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Recompile and compare instead of writing; fail on any drift")
    ),
    fetch: Flag.String("fetch").pipe(
      Flag.optional,
      Flag.withDescription("Refresh one chain-code entry's data of record from a live chain")
    ),
    rpcUrl: Flag.String("rpc-url").pipe(Flag.optional, Flag.withDescription("The JSON-RPC URL --fetch reads"))
  },
  run
).pipe(Command.withDescription("Compile devnet's contracts and generate module bytecode, fixtures and notices"))
