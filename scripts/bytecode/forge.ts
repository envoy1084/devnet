import { Effect, FileSystem, Path } from "effect"

import { SetupError } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

/** What forge writes per contract, as far as the pipeline reads it. */
export interface Artifact {
  readonly abi: ReadonlyArray<unknown>
  readonly bytecode: { readonly object: string; readonly linkReferences?: Readonly<Record<string, unknown>> }
  readonly deployedBytecode: { readonly object: string }
}

/**
 * Compiles the Foundry project at `project` into a fresh temporary directory (its own `foundry.toml` pins the
 * compiler and settings), and returns a reader of its artifacts: `"File.sol:Contract"`, or every contract of a file.
 */
export const build = Effect.fnUntraced(function*(project: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools
  const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "devnet-bytecode-" })
  const out = path.join(scratch, "out")
  yield* tools.run("forge", ["build", "--root", project, "--out", out, "--cache-path", path.join(scratch, "cache")])

  const read = (file: string, contract: string) =>
    fs.readFileString(path.join(out, file, `${contract}.json`)).pipe(
      Effect.map((text) => JSON.parse(text) as Artifact),
      Effect.mapError(() => SetupError.make({ message: `bytecode: forge wrote no artifact for ${file}:${contract}` }))
    )

  return {
    /** An artifact's JSON as forge wrote it. */
    raw: (file: string, contract: string) =>
      fs.readFileString(path.join(out, file, `${contract}.json`)).pipe(
        Effect.mapError(() => SetupError.make({ message: `bytecode: forge wrote no artifact for ${file}:${contract}` }))
      ),
    artifact: (id: string) => {
      const [file, contract] = id.split(":") as [string, string]
      return read(file, contract)
    },
    /** The contracts a source file defines, by name, sorted. */
    contractsOf: Effect.fnUntraced(function*(file: string) {
      const names = (yield* fs.readDirectory(path.join(out, file)))
        .filter((name) => name.endsWith(".json"))
        .map((name) => name.slice(0, -".json".length))
        .sort()
      return yield* Effect.forEach(names, (name) => Effect.map(read(file, name), (artifact) => ({ name, artifact })))
    })
  }
})
