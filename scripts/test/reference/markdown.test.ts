import { assert, describe, it } from "@effect/vitest"

import { firstSentence, makeAnchors, parseDocblock, relativeLink } from "../../reference/markdown.ts"

describe("markdown", () => {
  it("gives headings GitHub's anchors, numbering repeats", () => {
    const anchor = makeAnchors()
    assert.deepStrictEqual(
      ["Devnet (type)", "Devnet.Any", "Host access", "Models", "models"].map(anchor),
      ["devnet-type", "devnetany", "host-access", "models", "models-1"]
    )
  })

  it("links pages relative to each other", () => {
    assert.strictEqual(
      relativeLink("effect/Devnet.md", "viem/actions/time.md", "settime"),
      "../viem/actions/time.md#settime"
    )
    assert.strictEqual(relativeLink("devnet.md", "effect/Chain.md"), "effect/Chain.md")
  })

  it("ends the first sentence outside code spans", () => {
    assert.strictEqual(firstSentence("Calls `a.b`. Then\nmore."), "Calls `a.b`.")
    assert.strictEqual(firstSentence("No period"), "No period")
  })

  it("splits a docblock into its body and tags, leaving `@` inside code fences alone", () => {
    const docblock = parseDocblock([
      "/**",
      " * Summary.",
      " *",
      " * ```ts twoslash",
      " * @decorator()",
      " * ```",
      " *",
      " * @stability unstable",
      " * @since 0.0.1",
      " */"
    ].join("\n"))
    assert.strictEqual(docblock.body, "Summary.\n\n```ts\n@decorator()\n```")
    assert.deepStrictEqual([...docblock.tags], [["stability", "unstable"], ["since", "0.0.1"]])
  })
})
