#!/usr/bin/env node
/**
 * The `devnet` binary.
 *
 * @since 0.0.1
 */
import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Command from "effect/cli/Command"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import { createRequire } from "node:module"

import { formatFailure } from "../internal/formatError.ts"
import { cli } from "./internal/command.ts"

// `src/cli` and `dist/cli` are both two levels below the package root.
const { version } = createRequire(import.meta.url)("../../package.json") as { readonly version: string }

const fail = (lines: ReadonlyArray<string>, code: number) =>
  Effect.andThen(Console.error(lines.join("\n")), Effect.sync(() => void (process.exitCode = code)))

cli.pipe(
  Command.run({ version }),
  Effect.catchTags({
    CheckFailed: ({ check, problems }) => fail([...problems.map((problem) => `  ${problem}`), `${check}: failed`], 1),
    DevnetError: (error) => fail(formatFailure(error), 1),
    // The parse error was already printed with the command's help.
    ShowHelp: ({ errors }) => (errors.length > 0 ? Effect.sync(() => void (process.exitCode = 2)) : Effect.void)
  }),
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain
)
