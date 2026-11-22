import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"

const PublishedPackage = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  publishConfig: Schema.Struct({
    exports: Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Null]))
  }),
  peerDependencies: Schema.optional(Schema.Record(Schema.String, Schema.String))
})

export const rootDirectory = Effect.gen(function*() {
  const path = yield* Path.Path
  return path.resolve(import.meta.dirname, "..", "..")
})

export const publishedPackages = ["packages/devnet"] as const

export const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Json, { space: 2 }))

export const readPublishedPackage = Effect.fn("readPublishedPackage")(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* rootDirectory
  const contents = yield* fs.readFileString(path.join(root, directory, "package.json"))
  return yield* Schema.decodeEffect(Schema.fromJsonString(PublishedPackage))(contents)
})

export const entrypoints = (pkg: typeof PublishedPackage.Type) =>
  Arr.flatMap(
    Record.toEntries(pkg.publishConfig.exports),
    ([key, target]) =>
      target === null || key === "./package.json" || Str.includes("*")(key)
        ? []
        : [{ specifier: key === "." ? pkg.name : `${pkg.name}/${Str.slice(2)(key)}`, target }]
  )

export const importModule = (entries: ReadonlyArray<{ readonly specifier: string }>) =>
  Arr.join(
    Arr.map(entries, ({ specifier }, index) => `import * as _${index} from "${specifier}"\nexport { _${index} }\n`),
    ""
  )
