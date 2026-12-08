import { assert, describe, it } from "@effect/vitest"
import * as Fs from "node:fs"
import * as Path from "node:path"

const root = Path.join(import.meta.dirname, "..", "..", "src")
const forbidden = /from\s+["'](vitest|@effect\/vitest|vitest\/[^"']*)["']/

// Comments may show imports (TSDoc examples) that are not imports.
const code = (file: string) => Fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")

// Every module reached from `entry` through relative imports.
const reachable = (entry: string): ReadonlyArray<string> => {
  const seen = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const source = code(file)
    for (const match of source.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+\.ts)["']/g)) {
      visit(Path.resolve(Path.dirname(file), match[1]!))
    }
  }
  visit(entry)
  return [...seen]
}

describe("devnet/playwright imports", () => {
  it("never reaches Vitest", () => {
    const files = reachable(Path.join(root, "playwright", "index.ts"))
    const offending = files.filter((file) => forbidden.test(code(file)))
    assert.deepStrictEqual(offending.map((file) => Path.relative(root, file)), [])
  })
})
