/** A TypeScript block of a Markdown file: where it starts and its code. */
export interface Snippet {
  readonly file: string
  /** The 1-based line of the block's first code line. */
  readonly line: number
  readonly code: string
}

const fence = /^(\s*)(`{3,}|~{3,})\s*(\S*)(.*)$/

/**
 * The `ts` and `typescript` blocks of a Markdown file, except those whose info string says `nocheck` (a fragment or a
 * signature that is not meant to compile).
 */
export const extractSnippets = (file: string, markdown: string): ReadonlyArray<Snippet> => {
  const lines = markdown.split("\n")
  const snippets: Array<Snippet> = []
  for (let index = 0; index < lines.length; index++) {
    const opened = fence.exec(lines[index]!)
    if (opened === null) continue
    const [, , marker, language, rest] = opened
    const body: Array<string> = []
    let end = index + 1
    while (end < lines.length && !lines[end]!.trimStart().startsWith(marker!)) body.push(lines[end++]!)
    const checked = (language === "ts" || language === "typescript") && !/\bnocheck\b/.test(rest!)
    if (checked) snippets.push({ file, line: index + 2, code: body.join("\n") })
    index = end
  }
  return snippets
}

/** A snippet as a module file: blocks without imports or exports get `export {}` so their names stay local. */
export const moduleSource = (snippet: Snippet): string =>
  /^\s*(import|export)\s/m.test(snippet.code) ? `${snippet.code}\n` : `${snippet.code}\nexport {}\n`

const fileComment = /^\s*\/\/\s*((?:[\w.-]+\/)*[\w.-]+\.tsx?)\s*$/

/**
 * Where a snippet's generated file goes: a directory per Markdown page, and the path the block names in its first-line
 * comment (`// test/devnet.ts`), so blocks that import each other resolve. A block that names no file, or names one an
 * earlier block of the page already took, gets its line number.
 */
export const snippetPaths = (snippets: ReadonlyArray<Snippet>): ReadonlyArray<string> => {
  const taken = new Set<string>()
  return snippets.map((snippet) => {
    const page = snippet.file.replace(/\.md$/, "").replace(/[^\w-]+/g, "_")
    const named = fileComment.exec(snippet.code.split("\n")[0] ?? "")?.[1]
    const relative = named === undefined || named.includes("..") ? undefined : named
    const path = relative === undefined || taken.has(`${page}/${relative}`)
      ? `${page}/L${snippet.line}.ts`
      : `${page}/${relative}`
    taken.add(path)
    return path
  })
}

const diagnostic = /^(.+?)\((\d+),(\d+)\): (error .*)$/

/**
 * Maps a type checker's diagnostics on generated files back to Markdown lines: `ai-docs/a.md:12:5: error TS2304: …`.
 * Lines that are not diagnostics of a known generated file are kept as they are.
 */
export const mapDiagnostics = (
  output: string,
  generated: ReadonlyMap<string, Snippet>
): ReadonlyArray<string> =>
  output.split("\n").filter((line) => line.trim().length > 0).map((line) => {
    const match = diagnostic.exec(line.trim())
    if (match === null) return line
    const snippet = generated.get(match[1]!.replace(/^.*?tmp\/docs-snippets\/run-\d+\//, ""))
    if (snippet === undefined) return line
    return `${snippet.file}:${snippet.line + Number(match[2]) - 1}:${match[3]}: ${match[4]}`
  })
