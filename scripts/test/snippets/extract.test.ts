import { assert, describe, it } from "@effect/vitest"

import { extractSnippets, mapDiagnostics, moduleSource, snippetPaths } from "../../snippets/extract.ts"

const page = [
  "# Page",
  "",
  "```ts",
  "// test/devnet.ts",
  "export const answer = 42",
  "```",
  "",
  "```sh",
  "pnpm add devnet",
  "```",
  "",
  "````typescript",
  "const nested = \"```\"",
  "````",
  "",
  "```ts nocheck",
  "declare const broken: Missing",
  "```"
].join("\n")

describe("docs snippets", () => {
  it("extracts ts blocks with the line of their first code line, skipping other languages and nocheck", () => {
    assert.deepStrictEqual(extractSnippets("ai-docs/page.md", page), [
      { file: "ai-docs/page.md", line: 4, code: "// test/devnet.ts\nexport const answer = 42" },
      { file: "ai-docs/page.md", line: 13, code: "const nested = \"```\"" }
    ])
  })

  it("makes blocks without imports or exports into modules", () => {
    assert.strictEqual(moduleSource({ file: "a.md", line: 1, code: "const a = 1" }), "const a = 1\nexport {}\n")
    assert.strictEqual(moduleSource({ file: "a.md", line: 1, code: "export const a = 1" }), "export const a = 1\n")
  })

  it("places blocks at the file their comment names, once per page", () => {
    const snippets = [
      { file: "ai-docs/guides/a.md", line: 4, code: "// test/devnet.ts\nexport {}" },
      { file: "ai-docs/guides/a.md", line: 9, code: "// test/devnet.ts\nexport {}" },
      { file: "ai-docs/guides/a.md", line: 14, code: "// ../escape.ts\nexport {}" },
      { file: "ai-docs/guides/a.md", line: 19, code: "const x = 1" }
    ]
    assert.deepStrictEqual(snippetPaths(snippets), [
      "ai-docs_guides_a/test/devnet.ts",
      "ai-docs_guides_a/L9.ts",
      "ai-docs_guides_a/L14.ts",
      "ai-docs_guides_a/L19.ts"
    ])
  })

  it("maps diagnostics back to Markdown lines", () => {
    const generated = new Map([["ai-docs_a/test/devnet.ts", { file: "ai-docs/a.md", line: 10, code: "" }]])
    assert.deepStrictEqual(
      mapDiagnostics(
        "tmp/docs-snippets/run-42/ai-docs_a/test/devnet.ts(3,7): error TS2322: Type 'number' is not assignable to type 'string'.\n",
        generated
      ),
      ["ai-docs/a.md:12:7: error TS2322: Type 'number' is not assignable to type 'string'."]
    )
  })
})
