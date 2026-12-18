import { Console, Effect, FileSystem, Path } from "effect"
import { Argument, Command } from "effect/cli"

import { CheckFailed } from "../errors.ts"
import { Tools } from "../services/Tools.ts"
import { extractSnippets, mapDiagnostics, moduleSource, type Snippet, snippetPaths } from "../snippets/extract.ts"

// One folder per run, so runs at the same time never share files. It sits inside the devnet package so imports
// resolve as in a consumer project: the package's own dependencies (viem, effect) first, then the workspace root's.
const workspace = `packages/devnet/tmp/docs-snippets/run-${process.pid}`
const defaults = ["LLMS.md", "ai-docs/README.md", "ai-docs/src", "skills", "packages/devnet/README.md"]
// Generated pages show signatures (`declare …`), not programs.
const skipped = (file: string) => file.startsWith("ai-docs/reference/")

// Every Markdown file under the given files and directories, relative to the repository root.
const markdownFiles = Effect.fnUntraced(function*(paths: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const files: Array<string> = []
  for (const entry of paths) {
    const info = yield* fs.stat(entry)
    if (info.type !== "Directory") {
      files.push(entry)
      continue
    }
    for (const file of yield* fs.readDirectory(entry, { recursive: true })) {
      if (file.endsWith(".md") && !file.startsWith("node_modules/")) {
        files.push(path.join(entry, file).split(path.sep).join("/"))
      }
    }
  }
  return files.filter((file) => !skipped(file)).sort()
})

const tsconfig = {
  extends: "../../../../../tsconfig.tests.json",
  include: ["./**/*.ts"],
  references: [],
  compilerOptions: {
    rootDir: "../../../../..",
    noEmit: true,
    composite: false,
    incremental: false,
    declaration: false,
    declarationMap: false,
    noUnusedLocals: false,
    noUnusedParameters: false,
    plugins: []
  }
}

/** `node scripts/bin.ts docs-snippets [paths…]`: type-checks every TypeScript block of the docs and the README. */
export const docsSnippets = Command.make("docs-snippets", {
  paths: Argument.String("paths").pipe(Argument.variadic())
}, ({ paths }) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const tools = yield* Tools
    const files = yield* markdownFiles(paths.length === 0 ? defaults : paths)
    const snippets: Array<Snippet> = []
    for (const file of files) snippets.push(...extractSnippets(file, yield* fs.readFileString(file)))

    yield* fs.makeDirectory(workspace, { recursive: true })
    const generated = new Map<string, Snippet>()
    const targets = snippetPaths(snippets)
    for (const [index, snippet] of snippets.entries()) {
      const target = path.join(workspace, targets[index]!)
      generated.set(targets[index]!, snippet)
      yield* fs.makeDirectory(path.dirname(target), { recursive: true })
      yield* fs.writeFileString(target, moduleSource(snippet))
    }
    yield* fs.writeFileString(path.join(workspace, "tsconfig.json"), JSON.stringify(tsconfig, null, 2))

    const output = yield* tools.run("pnpm", ["exec", "tsc", "-p", path.join(workspace, "tsconfig.json")], {
      acceptExitCodes: [0, 1, 2]
    }).pipe(Effect.ensuring(Effect.ignore(fs.remove(workspace, { recursive: true }))))
    const problems = mapDiagnostics(output, generated)
    if (problems.length > 0) return yield* CheckFailed.make({ check: "docs-snippets", problems })
    yield* Console.log(`docs-snippets: ok (${snippets.length} blocks in ${files.length} files)`)
  })).pipe(Command.withDescription("Type-check the TypeScript blocks of the docs and the package README"))
