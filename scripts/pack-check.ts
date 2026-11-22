import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Arr from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"
import { run } from "./internal/command.ts"
import {
  encodeJson,
  entrypoints,
  importModule,
  publishedPackages,
  readPublishedPackage,
  rootDirectory
} from "./internal/workspace.ts"

class TarballMissing extends Data.TaggedError("TarballMissing")<{ readonly directory: string }> {
  override get message() {
    return `pnpm pack produced no tarball for ${this.directory}`
  }
}

const InstalledPackage = Schema.Struct({ version: Schema.String })

const installedVersion = Effect.fn("installedVersion")(function*(packageDirectory: string, name: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const contents = yield* fs.readFileString(path.join(packageDirectory, "node_modules", name, "package.json"))
  const installed = yield* Schema.decodeEffect(Schema.fromJsonString(InstalledPackage))(contents)
  return [name, installed.version] as const
})

const checkPackage = Effect.fn("checkPackage")(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* rootDirectory
  const packageDirectory = path.join(root, directory)
  const pkg = yield* readPublishedPackage(directory)
  const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "devnet-pack-check-" })

  yield* run("pnpm", ["pack", "--pack-destination", scratch], { cwd: packageDirectory })
  const files = yield* fs.readDirectory(scratch)
  const tarballs = Arr.filter(files, Str.endsWith(".tgz"))
  if (!Arr.isArrayNonEmpty(tarballs)) {
    return yield* new TarballMissing({ directory })
  }
  const tarball = path.join(scratch, Arr.headNonEmpty(tarballs))

  yield* Effect.log(`${pkg.name}: publint`)
  yield* run("pnpm", ["exec", "publint", "run", tarball, "--strict"], { cwd: root })
  yield* Effect.log(`${pkg.name}: are the types wrong`)
  yield* run("pnpm", ["exec", "attw", tarball, "--profile", "esm-only"], { cwd: root })

  const consumer = path.join(scratch, "consumer")
  yield* fs.makeDirectory(consumer)
  const peers = yield* Effect.forEach(
    Record.keys(pkg.peerDependencies ?? {}),
    (name) => installedVersion(packageDirectory, name),
    { concurrency: "unbounded" }
  )
  const manifest = yield* encodeJson({
    name: "devnet-consumer",
    private: true,
    type: "module",
    dependencies: Record.fromEntries([...peers, [pkg.name, `file:${tarball}`] as const])
  })
  yield* fs.writeFileString(path.join(consumer, "package.json"), manifest)
  yield* Effect.log(`${pkg.name}: installing into a consumer project`)
  yield* run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: consumer })

  const entries = entrypoints(pkg)
  yield* fs.writeFileString(path.join(consumer, "index.ts"), importModule(entries))
  const tsconfig = yield* encodeJson({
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
    files: ["index.ts"]
  })
  yield* fs.writeFileString(path.join(consumer, "tsconfig.json"), tsconfig)
  yield* Effect.log(`${pkg.name}: type-checking the consumer`)
  yield* run("pnpm", ["exec", "tsc", "-p", path.join(consumer, "tsconfig.json")], { cwd: root })
  yield* Effect.log(`${pkg.name}: importing ${entries.length} entry point(s) under Node`)
  yield* run("node", ["index.ts"], { cwd: consumer })
  yield* Effect.log(`${pkg.name}: pack-check ok`)
}, Effect.scoped)

const program = Effect.forEach(publishedPackages, checkPackage, { concurrency: 1, discard: true })

program.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain)
