import { Effect, FileSystem, Path } from "effect"

import { SetupError } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

// The settings of the fixtures' foundry.toml, so both toolchains compile the same contracts the same way.
const config = `import { defineConfig } from "hardhat/config"

export default defineConfig({
  solidity: {
    version: "0.8.30",
    settings: { evmVersion: "prague", metadata: { bytecodeHash: "none", appendCBOR: false } }
  }
})
`

/**
 * Compiles `files` (Solidity sources in `directory`) with Hardhat 3 in a temporary project that borrows the scripts
 * package's `node_modules`, and returns a reader of the artifacts it writes (`artifacts/contracts/<File>/<Name>.json`).
 */
export const build = Effect.fnUntraced(function*(directory: string, files: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools
  const project = yield* fs.makeTempDirectoryScoped({ prefix: "devnet-hardhat-" })
  yield* fs.makeDirectory(path.join(project, "contracts"))
  for (const file of files) yield* fs.copyFile(path.join(directory, file), path.join(project, "contracts", file))
  yield* fs.writeFileString(path.join(project, "package.json"), `{ "type": "module" }\n`)
  yield* fs.writeFileString(path.join(project, "hardhat.config.ts"), config)
  // Hardhat is a dependency of the scripts package, wherever the sources being compiled are.
  const modules = path.join(import.meta.dirname, "..", "node_modules")
  yield* fs.symlink(modules, path.join(project, "node_modules"))
  yield* tools.run(path.join(modules, ".bin", "hardhat"), ["build", "--quiet"], { cwd: project })
  return {
    raw: (file: string, contract: string) =>
      fs.readFileString(path.join(project, "artifacts", "contracts", file, `${contract}.json`)).pipe(
        Effect.mapError(() =>
          SetupError.make({ message: `bytecode: hardhat wrote no artifact for ${file}:${contract}` })
        )
      )
  }
})
