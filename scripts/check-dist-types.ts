import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Arr from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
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

class DistMissing extends Data.TaggedError("DistMissing")<{ readonly directory: string }> {
  override get message() {
    return `${this.directory}/dist is missing; run \`pnpm build\` first`
  }
}

const checkPackage = Effect.fn("checkPackage")(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* rootDirectory
  const packageDirectory = path.join(root, directory)
  const dist = path.join(packageDirectory, "dist")
  const built = yield* fs.exists(path.join(dist, "index.d.ts"))
  if (!built) {
    return yield* new DistMissing({ directory })
  }
  const pkg = yield* readPublishedPackage(directory)
  const entries = entrypoints(pkg)
  const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "devnet-dist-types-" })
  yield* fs.writeFileString(path.join(scratch, "index.ts"), importModule(entries))
  const paths = Record.fromEntries([
    ...Arr.map(
      entries,
      ({ specifier, target }) =>
        [specifier, [path.join(packageDirectory, Str.replace(/\.js$/, ".d.ts")(target))]] as const
    ),
    [`${pkg.name}/*`, [path.join(dist, "*")]] as const
  ])
  const config = yield* encodeJson({
    compilerOptions: {
      strict: true,
      exactOptionalPropertyTypes: true,
      noEmit: true,
      target: "ES2022",
      module: "NodeNext",
      moduleResolution: "NodeNext",
      skipLibCheck: false,
      types: ["node"],
      typeRoots: [path.join(root, "node_modules", "@types")],
      paths
    },
    files: ["index.ts"]
  })
  yield* fs.writeFileString(path.join(scratch, "tsconfig.json"), config)
  yield* run("pnpm", ["exec", "tsc", "-p", path.join(scratch, "tsconfig.json")], { cwd: root })
  yield* Effect.log(`${pkg.name}: ${entries.length} entry point(s) type-check without skipLibCheck`)
}, Effect.scoped)

const program = Effect.forEach(publishedPackages, checkPackage, { concurrency: 1, discard: true })

program.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain)
