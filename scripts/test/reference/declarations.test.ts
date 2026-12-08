import { assert, describe, it } from "@effect/vitest"

import {
  displayDeclaration,
  findExportDeclaration,
  maxDeclarationLines,
  statementEnd
} from "../../reference/declarations.ts"

describe("statementEnd", () => {
  it("ends a statement at the first unindented line outside brackets", () => {
    const text = "export type A =\n  | { readonly a: \"}\" }\n  | B\nexport const c = 1\n"
    assert.strictEqual(text.slice(0, statementEnd(text, 0)), "export type A =\n  | { readonly a: \"}\" }\n  | B")
  })
})

describe("findExportDeclaration", () => {
  it("follows an exported import and an `export *` to the declaring file", () => {
    const sources = new Map([
      ["src/index.ts", "import type { Options } from \"./plugin.ts\"\n\nexport type {\n  /** Docs. */\n  Options\n}\n"],
      ["src/plugin.ts", "export * from \"./internal/options.ts\"\n"],
      ["src/internal/options.ts", "export interface Options {\n  readonly port: number\n}\n\nexport const other = 1\n"]
    ])
    assert.strictEqual(
      findExportDeclaration(sources, "src/index.ts", "Options", "type"),
      "export interface Options {\n  readonly port: number\n}"
    )
    assert.isUndefined(findExportDeclaration(sources, "src/index.ts", "Missing", "type"))
  })

  it("follows a renamed re-export", () => {
    const sources = new Map([
      ["src/index.ts", "export { define as defineDevnet } from \"./devnet.ts\"\n"],
      ["src/devnet.ts", "export const define = (id: string) => id\n"]
    ])
    assert.strictEqual(
      findExportDeclaration(sources, "src/index.ts", "defineDevnet", "value"),
      "export const define = (id: string) => id"
    )
  })
})

describe("displayDeclaration", () => {
  it("keeps member docs unless the page lists the members", () => {
    const declaration = "export interface A {\n  /** The port. */\n  readonly port: number\n}"
    assert.strictEqual(displayDeclaration(declaration, { stripDocs: false }), declaration.replace("export ", ""))
    assert.strictEqual(
      displayDeclaration(declaration, { stripDocs: true }),
      "interface A {\n  readonly port: number\n}"
    )
  })

  it("drops a typed constant's initializer and keeps an untyped one", () => {
    assert.strictEqual(
      displayDeclaration("export const f: (a: number) => Effect<A, never, B> = make({\n  a: 1\n})", {
        stripDocs: false
      }),
      "declare const f: (a: number) => Effect<A, never, B>"
    )
    assert.strictEqual(
      displayDeclaration("export const url = \"https://example.com\"", { stripDocs: false }),
      "const url = \"https://example.com\""
    )
  })

  it("cuts a long declaration and says how much was left out", () => {
    const fields = Array.from({ length: maxDeclarationLines + 5 }, (_, index) => `  readonly field${index}: number`)
    const lines = displayDeclaration(`export interface Big {\n${fields.join("\n")}\n}`, { stripDocs: false }).split(
      "\n"
    )
    assert.strictEqual(lines.length, maxDeclarationLines + 1)
    assert.strictEqual(lines.at(-1), "// … 7 more lines")
  })

  it("shows a class without its method bodies", () => {
    const declaration = [
      "export class Failed extends Data.TaggedError(\"Failed\")<{",
      "  readonly reason: { readonly code: number }",
      "}> {",
      "  readonly kind = \"failed\"",
      "  constructor(options: {",
      "    readonly reason: { readonly code: number }",
      "  }) {",
      "    super(options)",
      "  }",
      "  override get message(): string {",
      "    return `failed: ${this.reason.code}`",
      "  }",
      "}"
    ].join("\n")
    assert.strictEqual(
      displayDeclaration(declaration, { stripDocs: false }),
      [
        "class Failed extends Data.TaggedError(\"Failed\")<{",
        "  readonly reason: { readonly code: number }",
        "}> {",
        "  readonly kind = \"failed\"",
        "  constructor(options: {",
        "    readonly reason: { readonly code: number }",
        "  })",
        "  override get message(): string",
        "}"
      ].join("\n")
    )
  })
})
