import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Str from "effect/String"
import { rootDirectory } from "./internal/workspace.ts"

class StripInternalMissing extends Data.TaggedError("StripInternalMissing")<{ readonly file: string }> {
  override get message() {
    return `Could not enable stripInternal in ${this.file}`
  }
}

const program = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* rootDirectory
  const file = path.join(root, ".config", "tsconfig.base.json")
  const contents = yield* fs.readFileString(file)
  const updated = Str.replace("\"stripInternal\": false", "\"stripInternal\": true")(contents)
  if (updated === contents) {
    return yield* new StripInternalMissing({ file })
  }
  yield* fs.writeFileString(file, updated)
  yield* Effect.log(`Enabled stripInternal in ${file}`)
})

program.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain)
