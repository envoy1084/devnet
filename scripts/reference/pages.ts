import * as Path from "node:path"

import {
  declarationAt,
  displayDeclaration,
  findExportDeclaration,
  isSpecifier,
  reexportOrigin
} from "./declarations.ts"
import { type Docblock, firstParagraph, firstSentence, hasText, makeAnchors, parseDocblock } from "./markdown.ts"
import type { Api, Description, Example, Model, SourceFile, Sources, Tags } from "./model.ts"

/** One export as a page shows it, with what it lacks filled in from the declaration it re-exports. */
export interface Entry {
  readonly api: Api
  readonly heading: string
  readonly anchor: string
  readonly tags: Tags
  readonly description: Description
  readonly examples: ReadonlyArray<Example>
  readonly declaration: string | undefined
  /** The public declaration this export re-exports, if any. */
  readonly origin: Api | undefined
  readonly members: ReadonlyArray<Api>
  /** A namespace's declarations. */
  readonly children: ReadonlyArray<Entry>
}

export interface Category {
  readonly name: string
  readonly heading: string
  readonly anchor: string
  readonly entries: ReadonlyArray<Entry>
}

/** A namespace export of a whole module (`export * as Name from "./Name.ts"`). */
export interface Submodule {
  readonly name: string
  readonly moduleName: string | undefined
  readonly summary: string | undefined
}

export interface ModulePage {
  readonly moduleName: string
  /** Relative to the reference root: `effect/Devnet.md`. */
  readonly path: string
  readonly docblock: Docblock
  /** The first sentence of the module TSDoc. */
  readonly summary: string | undefined
  readonly importLine: string
  readonly submodulesAnchor: string
  readonly submodules: ReadonlyArray<Submodule>
  /** Modules re-exported whole (`export * from`), by module name. */
  readonly exportsAllFrom: ReadonlyArray<string>
  readonly categories: ReadonlyArray<Category>
}

/** `devnet` is `devnet.md`; `devnet/effect/Devnet` is `effect/Devnet.md`. */
export const pagePath = (moduleName: string) =>
  moduleName === "devnet" ? "devnet.md" : `${moduleName.replace(/^devnet\//, "")}.md`

export const compareNames = (left: string, right: string) => {
  const byLowercase = left.toLowerCase().localeCompare(right.toLowerCase(), "en")
  return byLowercase !== 0 ? byLowercase : left < right ? -1 : left > right ? 1 : 0
}

const capitalize = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

// The module TSDoc; the tool misses it when the export after it has no blank line or comment between them, so a
// leading block without `@category` (which every export carries) counts too.
const moduleDocblock = (file: SourceFile, sources: Sources) => {
  const raw = file.moduleJSDoc?.raw
  if (raw !== undefined) return parseDocblock(raw)
  const text = (sources.get(file.file) ?? "").trimStart()
  const end = text.indexOf("*/")
  if (!text.startsWith("/**") || end === -1) return parseDocblock("")
  const leading = parseDocblock(text.slice(0, end + 2))
  return leading.tags.has("category") ? parseDocblock("") : leading
}

const groupBy = <A>(items: ReadonlyArray<A>, key: (item: A) => string) => {
  const groups = new Map<string, Array<A>>()
  for (const item of items) {
    const group = groups.get(key(item))
    if (group === undefined) groups.set(key(item), [item])
    else group.push(item)
  }
  return groups
}

const bySourceOrder = (left: Api, right: Api) => left.source.range[0] - right.source.range[0]

/** Everything the page builder looks up: modules by file, declarations by module and name, members by parent. */
export const makeIndex = (model: Model, sources: Sources) => {
  const moduleByFile = new Map(model.files.map((file) => [file.file, file.imports.module]))
  const declarations = groupBy(
    model.apis.filter((api) => api.kind === "root-declaration"),
    (api) => `${api.moduleName}\0${api.apiName}`
  )
  const children = groupBy(
    model.apis.filter((api) => api.kind === "member" || api.kind === "namespace-declaration"),
    (api) => `${api.moduleName}\0${api.parentApiName}`
  )
  const sourceText = (api: Api) => (sources.get(api.source.file) ?? "").slice(...api.source.range)
  const declarationOf = (moduleName: string, name: string, bucket: Api["bucket"]) => {
    const candidates = declarations.get(`${moduleName}\0${name}`) ?? []
    return candidates.find((api) => api.bucket === bucket) ?? candidates[0]
  }
  return {
    moduleByFile,
    sourceText,
    /** Members belong to the type when a type, a value or a namespace share its name. */
    membersOf: (api: Api) => {
      const sharesTypeName = api.bucket !== "type" &&
        declarationOf(api.moduleName, api.apiName, "type")?.bucket === "type"
      if (api.kind === "namespace" || sharesTypeName) return []
      return (children.get(`${api.moduleName}\0${api.apiName}`) ?? [])
        .filter((child) => child.kind === "member")
        .sort(bySourceOrder)
    },
    namespaceDeclarationsOf: (api: Api) =>
      (children.get(`${api.moduleName}\0${api.apiName}`) ?? []).filter((child) =>
        child.kind === "namespace-declaration"
      ),
    /** The public declarations a re-export leads to, nearest first. */
    originsOf: (api: Api) => {
      const chain: Array<Api> = []
      let current = api
      while (chain.length < 8 && isSpecifier(sourceText(current))) {
        const origin = reexportOrigin(sources, current.source.file, current.apiName)
        const moduleName = origin === undefined ? undefined : moduleByFile.get(origin.file)
        const next = moduleName === undefined ? undefined : declarationOf(moduleName, origin!.name, current.bucket)
        if (next === undefined) break
        chain.push(next)
        current = next
      }
      return chain
    }
  }
}

export type Index = ReturnType<typeof makeIndex>

const entryLabel = (api: Api, collides: boolean) => {
  const name = api.kind === "namespace-declaration" ? api.apiName : api.localName
  if (!collides) return name
  if (api.kind === "namespace") return `${name} (namespace)`
  return api.bucket === "type" ? `${name} (type)` : name
}

const makeEntry = (
  api: Api,
  heading: string,
  anchor: (heading: string) => string,
  index: Index,
  sources: Sources
): Entry => {
  const own = anchor(heading)
  const origins = index.originsOf(api)
  const lineage = [api, ...origins]
  const documented = lineage.find((candidate) => hasText(candidate.description.short)) ?? api
  const members = lineage.map(index.membersOf).find((list) => list.length > 0) ?? []
  const declared = lineage.find((candidate) => candidate.signature !== null)?.signature ??
    lineage
      .filter((candidate) => !isSpecifier(index.sourceText(candidate)))
      .map((candidate) => declarationAt(sources.get(candidate.source.file) ?? "", candidate.source.range))[0] ??
    findExportDeclaration(sources, api.source.file, api.apiName, api.bucket)
  const children = (api.kind === "namespace" ? index.namespaceDeclarationsOf(api) : [])
    .sort((left, right) => compareNames(left.apiName, right.apiName))
    .map((child) => makeEntry(child, child.apiName, anchor, index, sources))
  return {
    api,
    heading,
    anchor: own,
    tags: { ...api.tags, category: api.tags.category ?? origins[0]?.tags.category ?? null },
    description: documented.description,
    examples: lineage.find((candidate) => candidate.examples.length > 0)?.examples ?? [],
    declaration: declared === undefined || api.kind === "namespace"
      ? undefined
      : displayDeclaration(declared, { stripDocs: members.length > 0 }),
    origin: origins[0],
    members,
    children
  }
}

const importLine = (moduleName: string, apis: ReadonlyArray<Api>) => {
  const guided = apis.filter((api) => api.importGuidance !== null).sort((left, right) =>
    compareNames(left.id, right.id)
  )
  const namespace = guided.find((api) => api.importGuidance!.usage.endsWith(`.${api.apiName}`))
  if (namespace !== undefined && namespace.importGuidance!.style === "namespace-barrel") {
    return namespace.importGuidance!.importDeclaration
  }
  const specifier = /from\s+"([^"]+)"/.exec(guided[0]?.importGuidance?.importDeclaration ?? "")?.[1] ?? moduleName
  return `import { … } from "${specifier}"`
}

const submoduleOf = (api: Api, text: string, file: string, model: Model, sources: Sources): Submodule => {
  const target = /from\s+["']([^"']+)["']/.exec(text)?.[1]
  const resolved = target === undefined
    ? undefined
    : Path.posix.normalize(Path.posix.join(Path.posix.dirname(file), target))
  const targetFile = model.files.find((candidate) => candidate.file === resolved)
  const targetSummary = targetFile === undefined ? "" : firstParagraph(moduleDocblock(targetFile, sources).body)
  const summary = hasText(api.description.short)
    ? firstSentence(api.description.short)
    : targetSummary === ""
    ? undefined
    : firstSentence(targetSummary)
  return { name: api.apiName, moduleName: targetFile?.imports.module, summary }
}

/** Builds the page of one module: its TSDoc, import line and exports grouped by category, with stable anchors. */
export const buildPage = (file: SourceFile, model: Model, sources: Sources, index: Index): ModulePage => {
  const moduleName = file.imports.module
  const apis = model.apis.filter((api) => api.moduleName === moduleName)
  const docblock = moduleDocblock(file, sources)
  const isSubmodule = (api: Api) => api.kind === "namespace" && /^export\s+\*\s+as\s/.test(index.sourceText(api))
  const submodules = apis
    .filter(isSubmodule)
    .map((api) => submoduleOf(api, index.sourceText(api), file.file, model, sources))
    .sort((left, right) => compareNames(left.name, right.name))
  const topLevel = apis.filter((api) =>
    api.kind === "root-declaration" || (api.kind === "namespace" && !isSubmodule(api))
  )
  const nameCounts = groupBy(topLevel, (api) => api.localName)
  const labelled = topLevel.map((api) => ({ api, heading: entryLabel(api, nameCounts.get(api.localName)!.length > 1) }))
  const groups = groupBy(
    labelled,
    ({ api }) => api.tags.category ?? (api.kind === "namespace" ? "namespaces" : "other")
  )

  const anchor = makeAnchors()
  anchor(moduleName)
  const submodulesAnchor = submodules.length > 0 ? anchor("Modules") : ""
  const categories = [...groups.keys()].sort(compareNames).map((name): Category => {
    const heading = capitalize(name)
    return {
      name,
      heading,
      anchor: anchor(heading),
      entries: groups.get(name)!
        .sort((left, right) => compareNames(left.heading, right.heading))
        .map(({ api, heading }) => makeEntry(api, heading, anchor, index, sources))
    }
  })
  const summaryParagraph = firstParagraph(docblock.body)
  const exportsAllFrom = [...(sources.get(file.file) ?? "").matchAll(/^export\s+\*\s+from\s+["']([^"']+)["']/gm)]
    .map((match) =>
      index.moduleByFile.get(Path.posix.normalize(Path.posix.join(Path.posix.dirname(file.file), match[1]!)))
    )
    .filter((name) => name !== undefined)
  return {
    moduleName,
    path: pagePath(moduleName),
    docblock,
    summary: summaryParagraph === ""
      ? submodules.length > 0 ? `Every \`${moduleName}/*\` module as a namespace.` : undefined
      : firstSentence(summaryParagraph),
    importLine: importLine(moduleName, apis),
    submodulesAnchor,
    submodules,
    exportsAllFrom,
    categories
  }
}
