import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Path } from "effect"

import { generateAiDocs } from "../commands/aiDocs.ts"

describe("ai-docgen", () => {
  it.effect("ships the guide and its linked examples together and rejects a stale guide", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ai-docs-" })
      const file = (name: string) => path.join(root, name)
      const pkg = (name: string) => file(`packages/devnet/${name}`)
      yield* fs.makeDirectory(file("ai-docs/src/01_scripts/01_running"), { recursive: true })
      yield* fs.writeFileString(
        file("ai-docs/src/01_scripts/index.md"),
        "---\ntitle: \"Scripts\"\ndescription: \"Run locally.\"\n---\n"
      )
      yield* fs.writeFileString(file("ai-docs/src/01_scripts/01_running/index.md"), "# Running a script")
      yield* fs.writeFileString(file("ai-docs/src/index.md"), "# devnet\n\n[Guides](../README.md)")
      const source = "/**\n * @title Starting a script\n *\n * Use a local chain.\n */\nexport const id = 31337\n"
      yield* fs.writeFileString(file("ai-docs/src/01_scripts/01_start.ts"), source)
      yield* generateAiDocs(root, { check: false, pack: false })
      const guide = yield* fs.readFileString(file("LLMS.md"))
      assert.include(guide, "[Guides](./ai-docs/README.md)")
      assert.include(guide, "[Scripts](./ai-docs/src/01_scripts/LLMS.md)")
      const nested = yield* fs.readFileString(file("ai-docs/src/01_scripts/LLMS.md"))
      assert.include(nested, "## Starting a script\n\nUse a local chain.\n\n```ts\nexport const id = 31337\n```")
      assert.include(nested, "[Running a script](./01_running/index.md)")

      yield* generateAiDocs(root, { check: false, pack: true })
      assert.strictEqual(yield* fs.readFileString(pkg("AGENTS.md")), guide)
      assert.strictEqual(yield* fs.readFileString(pkg("CLAUDE.md")), guide)
      assert.strictEqual(yield* fs.readFileString(pkg("ai-docs/src/01_scripts/01_start.ts")), source)

      yield* fs.writeFileString(file("ai-docs/src/01_scripts/01_running/index.md"), "# Updated")
      const error = yield* Effect.flip(generateAiDocs(root, { check: true, pack: false }))
      assert.strictEqual(error._tag, "CheckFailed")
      assert.strictEqual(yield* fs.readFileString(file("LLMS.md")), guide)
    }).pipe(Effect.provide(NodeServices.layer)))
})
