import { Console, Effect, FileSystem, Formatter, Path } from "effect"
import { Command } from "effect/cli"
import { globSync } from "glob"

import { CheckFailed, SetupError } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

const compilerOptions = {
  strict: true,
  target: "ES2022",
  module: "NodeNext",
  moduleResolution: "NodeNext",
  allowImportingTsExtensions: true,
  types: ["node"]
}

/** The `devnet` import specifiers in `declaration` that name an internal module, which devnet's exports close. */
export const internalImports = (declaration: string): ReadonlyArray<string> =>
  Array.from(declaration.matchAll(/["'](devnet\/(?:[^"']*\/)?internal\/[^"']*)["']/g), (match) => match[1]!)

/**
 * Emits the declarations of the `declarationEmit` fixture, a package that publishes devnet declarations and
 * modules, against devnet as npm installs it (the publish `exports` and the built declarations). Fails when they
 * import a module devnet's exports close, then type-checks the fixture's consumer against them, as a project that
 * installs the package would. Returns the emitted files' total size.
 */
const declarationEmit = Effect.fn("distTypes.declarationEmit")(function*(root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools
  const devnet = path.join(root, "packages", "devnet")
  const fixture = path.join(devnet, "test", "fixtures", "declarationEmit")
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "declaration-emit-" })

  const installed = path.join(dir, "node_modules", "devnet")
  const manifest = JSON.parse(yield* fs.readFileString(path.join(devnet, "package.json")))
  yield* fs.makeDirectory(installed, { recursive: true })
  yield* fs.writeFileString(
    path.join(installed, "package.json"),
    Formatter.formatJson({ ...manifest, exports: manifest.publishConfig.exports })
  )
  for (const file of globSync("dist/**/*.d.ts", { cwd: devnet })) {
    yield* fs.makeDirectory(path.dirname(path.join(installed, file)), { recursive: true })
    yield* fs.copyFile(path.join(devnet, file), path.join(installed, file))
  }
  // devnet's dependencies and peers, which its declarations and the fixture import.
  for (const entry of yield* fs.readDirectory(path.join(devnet, "node_modules"))) {
    if (entry.startsWith(".")) continue
    yield* fs.symlink(path.join(devnet, "node_modules", entry), path.join(dir, "node_modules", entry))
  }

  for (const file of ["abi.ts", "declaration.ts"]) {
    yield* fs.makeDirectory(path.join(dir, "src"), { recursive: true })
    yield* fs.copyFile(path.join(fixture, file), path.join(dir, "src", file))
  }
  const emitConfig = path.join(dir, "tsconfig.json")
  yield* fs.writeFileString(
    emitConfig,
    Formatter.formatJson({
      compilerOptions: {
        ...compilerOptions,
        declaration: true,
        emitDeclarationOnly: true,
        skipLibCheck: true,
        rootDir: "src",
        outDir: "out"
      },
      include: ["src"]
    })
  )
  yield* tools.run("pnpm", ["exec", "tsc", "-p", emitConfig], { cwd: root })

  const emitted = globSync("out/**/*.d.ts", { cwd: dir })
  const problems = new Set<string>()
  let size = 0
  for (const file of emitted) {
    const declaration = yield* fs.readFileString(path.join(dir, file))
    size += declaration.length
    for (const specifier of internalImports(declaration)) problems.add(`${file}: imports ${specifier}`)
  }
  if (problems.size > 0) return yield* CheckFailed.make({ check: "declaration-emit", problems: [...problems] })

  yield* fs.copyFile(path.join(fixture, "consumer.ts"), path.join(dir, "out", "consumer.ts"))
  const consumerConfig = path.join(dir, "tsconfig.consumer.json")
  yield* fs.writeFileString(
    consumerConfig,
    Formatter.formatJson({
      compilerOptions: { ...compilerOptions, noEmit: true, skipLibCheck: false },
      files: ["out/consumer.ts"]
    })
  )
  yield* tools.run("pnpm", ["exec", "tsc", "-p", consumerConfig], { cwd: root })
  return size
})

/**
 * Type-checks every built declaration file with `skipLibCheck: false`, as a consumer's compiler does:
 * a broken public type fails here, not in a user's project. Then checks that a package publishing devnet
 * declarations emits declarations its own consumers can resolve. Run after `pnpm build`.
 */
const run = Effect.fn("distTypes")(
  function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const tools = yield* Tools
    const root = process.cwd()

    const declarations = globSync("packages/*/dist/**/*.d.ts", { cwd: root, absolute: true })
    const unbuilt = globSync("packages/*/", { cwd: root, absolute: true }).filter(
      (folder) => !declarations.some((file) => file.startsWith(path.join(folder, "dist") + path.sep))
    )
    if (unbuilt.length > 0) {
      return yield* SetupError.make({
        message: `${
          unbuilt.map((folder) => path.relative(root, folder)).join(", ")
        }: no declarations; run \`pnpm build\``
      })
    }

    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "dist-types-" })
    const tsconfig = path.join(dir, "tsconfig.json")
    yield* fs.writeFileString(
      tsconfig,
      Formatter.formatJson({
        compilerOptions: {
          strict: true,
          noEmit: true,
          target: "ES2022",
          module: "NodeNext",
          moduleResolution: "NodeNext",
          skipLibCheck: false,
          types: ["node"],
          typeRoots: [path.join(root, "node_modules", "@types")]
        },
        files: declarations
      })
    )
    yield* tools.run("pnpm", ["exec", "tsc", "-p", tsconfig], { cwd: root })
    yield* Console.log(`dist-types: ok (${declarations.length} declaration files)`)
    const size = yield* declarationEmit(root)
    yield* Console.log(`declaration-emit: ok (${size} bytes of declarations)`)
  },
  Effect.scoped,
  Effect.catchTag("PlatformError", (cause) => SetupError.make({ message: String(cause) }))
)

export const distTypes = Command.make("dist-types").pipe(
  Command.withDescription("Type-check the built declarations as a consumer would"),
  Command.withHandler(() => run())
)
