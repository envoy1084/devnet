/**
 * Loading a devnet declaration from a config module: the path resolved against the working directory, the module
 * imported (Node strips the types of a `.ts` config), and the named export checked with `Devnet.isDevnet`.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Fs from "node:fs"
import * as Path from "node:path"
import { pathToFileURL } from "node:url"

import * as Devnet from "../../effect/Devnet.ts"
import type * as DevnetError from "../../effect/DevnetError.ts"
import { invalidConfig } from "./errors.ts"

/**
 * The config files tried, in order, when none is given.
 *
 * @internal
 */
export const defaultConfigs: ReadonlyArray<string> = ["devnet.config.ts", "devnet.config.js", "devnet.config.mjs"]

const syntaxHint =
  "Node strips TypeScript types but cannot run TypeScript-only syntax (enums, namespaces, parameter properties): " +
  "compile the config, or run the CLI with Bun or tsx"

const describeImportError = (error: unknown): string => {
  const code = (error as { readonly code?: string }).code
  const text = error instanceof Error ? error.message : String(error)
  if (error instanceof SyntaxError || code === "ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX") return `${text}. ${syntaxHint}`
  return text
}

/**
 * Resolves the config path: `config` against `cwd`, else the first default config that exists.
 *
 * @internal
 */
export const resolveConfigPath = (
  command: string,
  config: string | undefined,
  cwd: string
): Effect.Effect<string, DevnetError.DevnetError> =>
  Effect.suspend(() => {
    if (config !== undefined) {
      const path = Path.resolve(cwd, config)
      return Fs.existsSync(path) ? Effect.succeed(path) : Effect.fail(invalidConfig(command, config, "does not exist"))
    }
    const found = defaultConfigs.map((name) => Path.join(cwd, name)).find((path) => Fs.existsSync(path))
    return found === undefined
      ? Effect.fail(
        invalidConfig(
          command,
          defaultConfigs[0]!,
          `no config found in ${cwd}; pass one, or create ${defaultConfigs[0]}`
        )
      )
      : Effect.succeed(found)
  })

/**
 * Imports a config module and returns its devnet declaration.
 *
 * @internal
 */
export const loadDeclaration = Effect.fnUntraced(function*(command: string, options: {
  readonly config: string | undefined
  readonly exportName: string
  readonly cwd?: string | undefined
}) {
  const path = yield* resolveConfigPath(command, options.config, options.cwd ?? process.cwd())
  const module = yield* Effect.tryPromise({
    try: () => import(pathToFileURL(path).href) as Promise<Record<string, unknown>>,
    catch: (error) => invalidConfig(command, path, `could not be imported: ${describeImportError(error)}`)
  })
  const declaration = module[options.exportName]
  if (!Devnet.isDevnet(declaration)) {
    const exports = Object.keys(module).join(", ") || "none"
    return yield* invalidConfig(
      command,
      path,
      `its export "${options.exportName}" is not a devnet declaration (exports: ${exports}); pass --export <name>`
    )
  }
  return { path, declaration }
})
