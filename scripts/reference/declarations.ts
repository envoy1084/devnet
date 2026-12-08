import * as Path from "node:path"

import type { Sources } from "./model.ts"

/** The longest declaration a page shows before it is cut; an untyped `const` shows less of its initializer. */
export const maxDeclarationLines = 60
const maxInitializerLines = 20

const opening = new Set(["(", "[", "{"])
const closing = new Set([")", "]", "}"])

// The index after a string, template literal or comment that starts at `index`, or `index` when none does.
const skipLiteral = (text: string, index: number) => {
  const char = text[index]
  if (char === "/" && text[index + 1] === "/") {
    const end = text.indexOf("\n", index)
    return end === -1 ? text.length : end
  }
  if (char === "/" && text[index + 1] === "*") {
    const end = text.indexOf("*/", index + 2)
    return end === -1 ? text.length : end + 2
  }
  if (char !== "\"" && char !== "'" && char !== "`") return index
  for (let at = index + 1; at < text.length; at++) {
    if (text[at] === "\\") at++
    else if (text[at] === char) return at + 1
  }
  return text.length
}

/**
 * The end of the top-level statement starting at `start`. Sources are dprint-formatted, so a statement ends at a line
 * break outside brackets when the next line is blank or starts at column 0 (continuations are indented).
 */
export const statementEnd = (text: string, start: number) => {
  let depth = 0
  for (let index = start; index < text.length; index++) {
    const skipped = skipLiteral(text, index)
    if (skipped !== index) {
      index = skipped - 1
      continue
    }
    const char = text[index]!
    if (opening.has(char)) depth++
    else if (closing.has(char)) depth--
    else if (char === "\n" && depth <= 0) {
      const next = text[index + 1]
      if (next === undefined || next === "\n" || (next !== " " && !closing.has(next))) return index
    }
  }
  return text.length
}

const lineStart = (text: string, index: number) => text.lastIndexOf("\n", index - 1) + 1

/** The statement text of a declaration from its source range, which may start at the name (`name: Type = …`). */
export const declarationAt = (text: string, range: readonly [number, number]) =>
  text.slice(lineStart(text, range[0]), range[1])

/** Whether a range covers only an export specifier (`Name`, `type Name`, `name as alias`): a re-export. */
export const isSpecifier = (text: string) => /^(type\s+)?[\w$]+(\s+as\s+[\w$]+)?$/.test(text.trim())

const escape = (name: string) => name.replace(/\$/g, "\\$")

const typeKeywords = "interface|type|class|enum|namespace"
const valueKeywords = "const|let|function\\*?|class|enum|namespace"

const findDeclaration = (text: string, name: string, bucket: "type" | "value" | null) => {
  const keywords = bucket === "type"
    ? typeKeywords
    : bucket === "value"
    ? valueKeywords
    : `${typeKeywords}|const|let|function`
  const pattern = new RegExp(
    `^export\\s+(?:declare\\s+)?(?:abstract\\s+)?(?:async\\s+)?(?:${keywords})\\s+${escape(name)}\\b`,
    "m"
  )
  const match = pattern.exec(text)
  return match === null ? undefined : text.slice(match.index, statementEnd(text, match.index))
}

interface Specifier {
  readonly original: string
  readonly local: string
  readonly from: string | undefined
}

// `export { a, type b as c } from "x"` and `import { a, type b as c } from "x"`, with their TSDoc removed.
const specifiers = (text: string, keyword: "export" | "import") => {
  const found: Array<Specifier> = []
  const pattern = new RegExp(`^${keyword}\\s+(?:type\\s+)?\\{`, "gm")
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    const end = statementEnd(text, match.index)
    const statement = text.slice(match.index, end).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    const list = statement.slice(statement.indexOf("{") + 1, statement.lastIndexOf("}"))
    const from = /\}\s*from\s*["']([^"']+)["']/.exec(statement)?.[1]
    for (const entry of list.split(",")) {
      const parts = /^(?:type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?$/.exec(entry.trim())
      if (parts !== null) found.push({ original: parts[1]!, local: parts[2] ?? parts[1]!, from })
    }
  }
  return found
}

const resolveModule = (file: string, specifier: string) =>
  specifier.startsWith(".") ? Path.posix.normalize(Path.posix.join(Path.posix.dirname(file), specifier)) : undefined

/** Where `file` gets an export named `name` from, one hop: an `export { … } from` or an imported name it exports. */
export const reexportOrigin = (sources: Sources, file: string, name: string) => {
  const text = sources.get(file)
  if (text === undefined) return undefined
  const exported = specifiers(text, "export").find((specifier) => specifier.local === name)
  if (exported === undefined) return undefined
  const via = exported.from === undefined
    ? specifiers(text, "import").find((specifier) =>
      specifier.local === exported.original && specifier.from !== undefined
    )
    : exported
  const target = via?.from === undefined ? undefined : resolveModule(file, via.from)
  return target === undefined ? undefined : { file: target, name: via!.original }
}

/** The statement declaring the export `name` of `file`, following re-exports, imports and `export *` to its source. */
export const findExportDeclaration = (
  sources: Sources,
  file: string,
  name: string,
  bucket: "type" | "value" | null,
  hops = 0
): string | undefined => {
  const text = sources.get(file)
  if (text === undefined || hops > 8) return undefined
  const declared = findDeclaration(text, name, bucket)
  if (declared !== undefined) return declared
  const origin = reexportOrigin(sources, file, name)
  if (origin !== undefined) return findExportDeclaration(sources, origin.file, origin.name, bucket, hops + 1)
  for (const match of text.matchAll(/^export\s+\*\s+from\s+["']([^"']+)["']/gm)) {
    const target = resolveModule(file, match[1]!)
    const found = target === undefined ? undefined : findExportDeclaration(sources, target, name, bucket, hops + 1)
    if (found !== undefined) return found
  }
  return undefined
}

// The index of the `=` that starts a `const` initializer, after its type annotation.
const initializerStart = (text: string) => {
  let depth = 0
  for (let index = text.indexOf(":"); index !== -1 && index < text.length; index++) {
    const skipped = skipLiteral(text, index)
    if (skipped !== index) {
      index = skipped - 1
      continue
    }
    const char = text[index]!
    if (char === "=" && text[index + 1] === ">") index++
    else if (opening.has(char) || char === "<") depth++
    else if (closing.has(char) || char === ">") depth--
    else if (char === "=" && depth === 0) return index
  }
  return -1
}

const lastNonSpace = (text: string) => text.trimEnd().at(-1)
const typeContext = new Set([":", "|", "&", ",", "(", "=", "<"])

/**
 * A class without the bodies of its constructor, methods and accessors: the members a reader calls, not their
 * implementation. A `{` at member level opens a body when the member has a parameter list, no initializer, and the
 * `{` does not start a type (after `:`, `|`, …).
 */
export const elideMethodBodies = (text: string) => {
  let output = ""
  let depth = 0
  let hasParameters = false
  let hasInitializer = false
  for (let index = 0; index < text.length; index++) {
    const skipped = skipLiteral(text, index)
    if (skipped !== index) {
      output += text.slice(index, skipped)
      index = skipped - 1
      continue
    }
    const char = text[index]!
    if (char === "=" && text[index + 1] === ">") {
      output += "=>"
      index++
      continue
    }
    const opensBody = char === "{" && depth === 1 && hasParameters && !hasInitializer &&
      !typeContext.has(lastNonSpace(output) ?? "")
    if (opensBody) {
      let inner = 1
      while (inner > 0 && ++index < text.length) {
        const next = skipLiteral(text, index)
        if (next !== index) index = next - 1
        else if (text[index] === "{") inner++
        else if (text[index] === "}") inner--
      }
      output = output.trimEnd()
      continue
    }
    if (depth === 1 && char === "(") hasParameters = true
    if (depth === 1 && char === "=") hasInitializer = true
    if (depth === 1 && char === "\n") {
      hasParameters = false
      hasInitializer = false
    }
    if (opening.has(char) || char === "<") depth++
    else if (closing.has(char) || char === ">") depth--
    output += char
  }
  return output.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n")
}

/**
 * A declaration as a page shows it: without `export`, without TSDoc when its members are listed separately, a class
 * without method bodies, a typed `const` without its initializer, and cut after `maxDeclarationLines`.
 */
export const displayDeclaration = (declaration: string, options: { readonly stripDocs: boolean }) => {
  let text = declaration.trim().replace(/^export\s+/, "")
  if (options.stripDocs) {
    text = text.replace(/^[ \t]*\/\*\*[\s\S]*?\*\/[ \t]*\n/gm, "").replace(/\/\*\*[\s\S]*?\*\/\s*/g, "")
  }
  if (/^(?:declare\s+)?(?:abstract\s+)?class\s/.test(text)) text = elideMethodBodies(text)
  const typedConst = /^(?:declare\s+)?const\s+[\w$]+\s*:/.test(text)
  if (typedConst) {
    const initializer = initializerStart(text)
    if (initializer !== -1) text = text.slice(0, initializer).trimEnd()
    if (!text.startsWith("declare ")) text = `declare ${text}`
  }
  const limit = /^(?:declare\s+)?const\s+[\w$]+\s*=/.test(text) ? maxInitializerLines : maxDeclarationLines
  const lines = text.split("\n")
  if (lines.length <= limit) return text
  return [...lines.slice(0, limit), `// … ${lines.length - limit} more lines`].join("\n")
}
