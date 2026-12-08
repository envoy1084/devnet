import * as Path from "node:path"

/** Whether TSDoc text says anything: the model has `""` as well as `null` for a missing description. */
export const hasText = (text: string | null | undefined): text is string =>
  text !== null && text !== undefined && text.trim() !== ""

/** The anchor GitHub gives a heading (github-slugger, without the duplicate suffix). */
export const slug = (heading: string) =>
  heading.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "").replace(/ /g, "-")

/** Assigns anchors in page order the way GitHub does: a repeated slug gets `-1`, `-2`, …. */
export const makeAnchors = () => {
  const seen = new Map<string, number>()
  return (heading: string) => {
    const base = slug(heading)
    const count = seen.get(base)
    seen.set(base, (count ?? -1) + 1)
    return count === undefined ? base : `${base}-${count + 1}`
  }
}

/** A link target from one generated page to another (both paths relative to the reference root). */
export const relativeLink = (from: string, to: string, anchor?: string) => {
  const target = Path.posix.relative(Path.posix.dirname(from), to)
  return anchor === undefined ? target : `${target}#${anchor}`
}

/** Drops the test-runner info after the language of every fence opener (`ts import.meta.vitest` becomes `ts`). */
export const normalizeFences = (markdown: string) => markdown.replace(/^(\s*```\w+)[^\n]*$/gm, "$1")

export const fence = (code: string, language = "ts") => `\`\`\`${language}\n${code.trimEnd()}\n\`\`\``

/** Indents every line after the first, so multi-line text stays inside a list item. */
export const listItem = (text: string) => `- ${text.trim().replace(/\n/g, "\n  ")}`

/** The first sentence of a paragraph, with its line breaks joined; a period inside backticks does not end it. */
export const firstSentence = (paragraph: string) => {
  const text = paragraph.replace(/\s*\n\s*/g, " ").trim()
  let inCode = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === "`") inCode = !inCode
    if (
      !inCode && (char === "." || char === "!" || char === "?") &&
      (index + 1 === text.length || text[index + 1] === " ")
    ) {
      return text.slice(0, index + 1)
    }
  }
  return text
}

export interface Docblock {
  /** The Markdown before the first block tag. */
  readonly body: string
  readonly tags: ReadonlyMap<string, string>
}

/** Splits a raw `/** … *\/` comment into its Markdown body and its block tags (`@since 0.0.1`). */
export const parseDocblock = (raw: string): Docblock => {
  const lines = raw
    .replace(/^\s*\/\*\*/, "")
    .replace(/\*\/\s*$/, "")
    .split("\n")
    .map((line) => line.replace(/^\s*\* ?/, "").trimEnd())
  const body: Array<string> = []
  const tags = new Map<string, string>()
  let tag: string | undefined
  let inFence = false
  for (const line of lines) {
    if (line.trimStart().startsWith("```")) inFence = !inFence
    const match = inFence ? null : /^@(\w+)\s*(.*)$/.exec(line)
    if (match !== null) {
      tag = match[1]!
      tags.set(tag, match[2]!.trim())
      continue
    }
    if (tag === undefined) {
      body.push(line)
      continue
    }
    if (line.trim() !== "") tags.set(tag, `${tags.get(tag)} ${line.trim()}`.trim())
  }
  return { body: normalizeFences(body.join("\n").trim()), tags }
}

/** The first paragraph of a Markdown body: its summary. */
export const firstParagraph = (markdown: string) => markdown.split(/\n\s*\n/)[0]?.trim() ?? ""
