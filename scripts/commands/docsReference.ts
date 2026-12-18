import { Console, Effect, FileSystem, Path } from "effect"
import { Command, Flag } from "effect/cli"

import { CheckFailed, SetupError } from "../errors.ts"
import { renderReference } from "../reference/generate.ts"
import type { Model } from "../reference/model.ts"
import { Tools } from "../services/Tools.ts"

const modelFile = ".data/jsdocs.json"
const output = "ai-docs/reference"

/** What differs between the generated reference and the files on disk, one line per file. */
export const referenceProblems = (generated: ReadonlyMap<string, string>, current: ReadonlyMap<string, string>) =>
  [
    ...[...generated.keys()].filter((file) => !current.has(file)).map((file) => `${output}/${file}: missing`),
    ...[...generated.entries()]
      .filter(([file, text]) => current.has(file) && current.get(file) !== text)
      .map(([file]) => `${output}/${file}: stale`),
    ...[...current.keys()].filter((file) => !generated.has(file)).map((file) => `${output}/${file}: not generated`)
  ].sort()

// Markdown files under `directory` by path relative to it; none when it does not exist.
const readMarkdown = Effect.fnUntraced(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  if (!(yield* fs.exists(directory))) return new Map<string, string>()
  const files = (yield* fs.readDirectory(directory, { recursive: true })).filter((file) => file.endsWith(".md")).sort()
  const entries = yield* Effect.forEach(files, (file) =>
    fs.readFileString(path.join(directory, file)).pipe(
      Effect.map((text) => [file.split(path.sep).join("/"), text] as const)
    ))
  return new Map(entries)
})

const writeFiles = Effect.fnUntraced(function*(directory: string, files: ReadonlyMap<string, string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  for (const [file, text] of files) {
    const target = path.join(directory, file)
    yield* fs.makeDirectory(path.dirname(target), { recursive: true })
    yield* fs.writeFileString(target, text)
  }
})

// The package sources the model points into (every `.ts` under each package's `src`), for declarations it lacks.
const readSources = Effect.fnUntraced(function*(root: string, model: Model) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const sourceRoots = [...new Set(model.files.map((file) => /^packages\/[^/]+\/src/.exec(file.file)?.[0]))]
    .filter((directory) => directory !== undefined)
  const sources = new Map<string, string>()
  for (const directory of sourceRoots) {
    const files = (yield* fs.readDirectory(path.join(root, directory), { recursive: true })).filter((file) =>
      file.endsWith(".ts")
    )
    for (const file of files) {
      const relative = `${directory}/${file.split(path.sep).join("/")}`
      sources.set(relative, yield* fs.readFileString(path.join(root, relative)))
    }
  }
  return sources
})

const readModel = Effect.fnUntraced(function*(root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const text = yield* fs.readFileString(path.join(root, modelFile))
  const model = yield* Effect.try({
    try: () => JSON.parse(text) as Model,
    catch: (cause) => SetupError.make({ message: `docs-reference: ${modelFile} is not JSON (${String(cause)})` })
  })
  if (!Array.isArray(model.files) || !Array.isArray(model.apis)) {
    return yield* SetupError.make({ message: `docs-reference: ${modelFile} has no files or apis` })
  }
  return model
})

// dprint formats the pages the way `pnpm format` would, in a scratch directory under `tmp/` (inside the config root).
const format = Effect.fnUntraced(function*(root: string, files: ReadonlyMap<string, string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools
  yield* fs.makeDirectory(path.join(root, "tmp"), { recursive: true })
  const scratch = yield* fs.makeTempDirectoryScoped({ directory: path.join(root, "tmp"), prefix: "docs-reference-" })
  yield* writeFiles(scratch, files)
  const pattern = `${path.relative(root, scratch).split(path.sep).join("/")}/**/*.md`
  yield* tools.run("pnpm", [
    "exec",
    "dprint",
    "fmt",
    "--no-gitignore",
    "--includes-override",
    pattern,
    "--excludes-override",
    "**/node_modules"
  ], { cwd: root })
  return yield* readMarkdown(scratch)
}, Effect.scoped)

/** Generates the reference from a fresh TSDoc model: Markdown by path relative to `ai-docs/reference`, formatted. */
export const generateReference = Effect.fnUntraced(function*(root: string) {
  const tools = yield* Tools
  yield* tools.run("pnpm", ["exec", "effect-kit-jsdocs"], { cwd: root })
  const model = yield* readModel(root)
  const sources = yield* readSources(root, model)
  return yield* format(root, renderReference(model, sources))
})

const run = Effect.fnUntraced(function*(options: { readonly check: boolean }) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = process.cwd()
  const directory = path.join(root, output)
  const generated = yield* generateReference(root)
  const current = yield* readMarkdown(directory)
  const problems = referenceProblems(generated, current)
  if (options.check) {
    if (problems.length > 0) return yield* CheckFailed.make({ check: "docs-reference", problems })
    return yield* Console.log(`docs-reference: ok (${generated.size} files)`)
  }
  const changed = new Map([...generated].filter(([file, text]) => current.get(file) !== text))
  yield* writeFiles(directory, changed)
  for (const file of current.keys()) {
    if (!generated.has(file)) yield* fs.remove(path.join(directory, file))
  }
  return yield* Console.log(`docs-reference: ${problems.length} of ${generated.size} files updated in ${output}`)
})

export const docsReference = Command.make(
  "docs-reference",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail when ai-docs/reference differs from a fresh generation, instead of writing it")
    )
  },
  ({ check }) => run({ check })
).pipe(Command.withDescription("Generate the API reference in ai-docs/reference from the TSDoc model"))
