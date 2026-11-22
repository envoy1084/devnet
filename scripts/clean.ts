import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import { publishedPackages, rootDirectory } from "./internal/workspace.ts"

const program = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* rootDirectory
  const targets = Arr.flatMap(publishedPackages, (directory) => [
    path.join(root, directory, "dist"),
    path.join(root, directory, "tsconfig.tsbuildinfo"),
    path.join(root, directory, "coverage")
  ])
  yield* Effect.forEach(targets, (target) => fs.remove(target, { recursive: true, force: true }), {
    concurrency: "unbounded",
    discard: true
  })
  yield* Effect.log(`Removed build output from ${publishedPackages.length} package(s)`)
})

program.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain)
