import { assert, describe, it } from "@effect/vitest"

import { referenceProblems } from "../../commands/docsReference.ts"
import { renderReference } from "../../reference/generate.ts"
import { model, sources } from "./sample.ts"

const files = renderReference(model, sources)
const page = (path: string) => {
  const text = files.get(path)
  assert.isDefined(text, `${path} is generated`)
  return text!
}

const headings = (text: string, level: number) =>
  text.split("\n").filter((line) => line.startsWith(`${"#".repeat(level)} `))

describe("renderReference", () => {
  it("writes the index and one page per module, at paths from the module names", () => {
    assert.deepStrictEqual([...files.keys()].sort(), [
      "README.md",
      "assert.md",
      "devnet.md",
      "effect.md",
      "effect/Devnet.md",
      "effect/Errors.md"
    ])
  })

  it("groups exports by category in sorted order, and labels a name shared by a type and a value", () => {
    const text = page("effect/Devnet.md")
    assert.include(text, "[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors)")
    assert.deepStrictEqual(headings(text, 2), [
      "## Constructors",
      "## Errors",
      "## Models",
      "## Namespaces",
      "## Schemas"
    ])
    assert.deepStrictEqual(headings(text, 3), [
      "### make",
      "### DeclarationError",
      "### Devnet (type)",
      "### Manifest (type)",
      "### Devnet (namespace)",
      "### Manifest"
    ])
    assert.deepStrictEqual(headings(text, 4), ["#### Devnet.Any"])
  })

  it("renders the module TSDoc, its import line and stability, without the test-runner fence info", () => {
    const text = page("effect/Devnet.md")
    assert.isTrue(
      text.startsWith("# devnet/effect/Devnet\n\nA devnet: several chains, declared once, started together.")
    )
    assert.include(text, "**Example** (Declaring a devnet)\n\n```ts\nimport { Devnet } from \"devnet/effect\"")
    assert.notInclude(text, "import.meta.vitest")
    assert.include(text, "```ts\nimport { … } from \"devnet/effect/Devnet\"\n```\n\nSince 0.0.1. Stability: unstable.")
  })

  it("falls back to the source declaration when the model has no signature", () => {
    const text = page("effect/Devnet.md")
    // Members are listed with their docs, so the interface is shown without them.
    assert.include(
      text,
      "```ts\ninterface Devnet<Id extends string> {\n  readonly identifier: Id\n  readonly chains: ReadonlyArray<string>\n}\n```"
    )
    assert.include(text, "**Members**\n\n- `identifier`: The devnet's identifier.")
    assert.include(text, "```ts\ndeclare const Manifest: Schema.Codec<Manifest>\n```")
    assert.include(text, "```ts\ndeclare function make<Id extends string>(id: Id): Devnet<Id>\n```")
    assert.include(text, "  constructor(reason: string)\n  get summary(): string\n}")
    assert.notInclude(text, "this.reason = reason")
  })

  it("renders examples with their titles", () => {
    assert.include(page("effect/Devnet.md"), "**Example** (A local devnet)\n\n```ts\nDevnet.make(\"local\")\n```")
  })

  it("documents a re-export from the declaration it re-exports, with a link to it", () => {
    const text = page("devnet.md")
    assert.include(text, "### Devnet\n\nSince 0.0.1. Stability: unstable.\n\nA devnet declaration.")
    assert.include(text, "Re-exported from [`devnet/effect/Devnet`](effect/Devnet.md#devnet-type).")
    assert.include(text, "Also exports everything from [`devnet/effect/Errors`](effect/Errors.md).")
  })

  it("reads a re-export of an internal file from its source", () => {
    assert.include(
      page("assert.md"),
      "```ts\ntype CallLike = {\n  readonly to: Address\n  readonly data?: string | undefined\n}\n```"
    )
  })

  it("lists a barrel's namespaces with links and the modules' summaries", () => {
    const text = page("effect.md")
    assert.include(text, "Every `devnet/effect/*` module as a namespace.")
    assert.include(
      text,
      "## Modules\n\n- [`Devnet`](effect/Devnet.md): A devnet: several chains, declared once, started together."
    )
  })

  it("indexes every module by group with its summary and stability", () => {
    const readme = page("README.md")
    assert.include(readme, "Regenerate with `node scripts/bin.ts docs-reference`.")
    assert.deepStrictEqual(headings(readme, 2), ["## Promise API", "## Effect API", "## Other entry points"])
    assert.include(
      readme,
      "- [`devnet`](devnet.md): Local blockchain environments for viem: the Promise API. Stability: unstable."
    )
    assert.include(
      readme,
      "- [`devnet/effect`](effect.md): Every `devnet/effect/*` module as a namespace. Stability: unstable.\n- [`devnet/effect/Devnet`](effect/Devnet.md)"
    )
    assert.include(readme, "- [`devnet/assert`](assert.md): Assertions on a viem client. Stability: stable.")
  })

  it("renders the same files whatever the order of the model", () => {
    const shuffled = { files: [...model.files].reverse(), apis: [...model.apis].reverse() }
    assert.deepStrictEqual(renderReference(shuffled, sources), files)
    const oneNewline = (text: string) => text.endsWith("\n") && !text.endsWith("\n\n")
    assert.deepStrictEqual([...files].filter(([, text]) => !oneNewline(text)).map(([path]) => path), [])
  })
})

describe("referenceProblems", () => {
  it("lists missing, stale and extra files", () => {
    const generated = new Map([["README.md", "a\n"], ["devnet.md", "b\n"]])
    const current = new Map([["devnet.md", "old\n"], ["gone.md", "c\n"]])
    assert.deepStrictEqual(referenceProblems(generated, current), [
      "ai-docs/reference/README.md: missing",
      "ai-docs/reference/devnet.md: stale",
      "ai-docs/reference/gone.md: not generated"
    ])
    assert.deepStrictEqual(referenceProblems(generated, generated), [])
  })
})
