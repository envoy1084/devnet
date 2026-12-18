import { fence, hasText, listItem, relativeLink } from "./markdown.ts"
import type { Api, See, Tags } from "./model.ts"
import type { Entry, ModulePage } from "./pages.ts"
import { pagePath } from "./pages.ts"

/** Where an API is documented: its page (relative to the reference root) and anchor. */
export interface Location {
  readonly path: string
  readonly anchor: string
}

export type Locate = (apiId: string) => Location | undefined

const badges = (tags: Tags) =>
  [
    tags.since === null ? undefined : `Since ${tags.since}.`,
    tags.stability === null ? undefined : `Stability: ${tags.stability}.`
  ].filter((badge) => badge !== undefined).join(" ")

const deprecation = (text: string | null) =>
  text === null ? [] : [hasText(text) ? `**Deprecated:** ${text.trim()}` : "**Deprecated.**"]

const section = (title: string, text: string | null) => hasText(text) ? [`**${title}**`, text.trim()] : []

const memberLine = (member: Api) => {
  const name = `\`${member.memberPath.join(".")}\``
  const description = member.description.short
  return listItem(hasText(description) ? `${name}: ${description.trim()}` : name)
}

const seeLine = (see: See, from: string, locate: Locate) => {
  let text = see.text.trim()
  for (const link of see.links) {
    const location = link.resolution.apiId === undefined ? undefined : locate(link.resolution.apiId)
    if (location === undefined) continue
    const target = relativeLink(from, location.path, location.anchor)
    const code = `\`${link.target}\``
    text = text.includes(code) ? text.replace(code, `[${code}](${target})`) : `${text} ([${code}](${target}))`
  }
  return listItem(text)
}

const renderEntry = (entry: Entry, level: number, from: string, locate: Locate): ReadonlyArray<string> => {
  const { api, description } = entry
  const origin = entry.origin === undefined ? undefined : locate(entry.origin.id)
  const blocks = [
    `${"#".repeat(level)} ${entry.heading}`,
    badges(entry.tags),
    ...deprecation(entry.tags.deprecated),
    ...(hasText(description.short) ? [description.short.trim()] : []),
    ...section("When to use", description.whenToUse),
    ...section("Details", description.details),
    ...section("Gotchas", description.gotchas),
    ...(entry.declaration === undefined ? [] : [fence(entry.declaration)]),
    ...(entry.tags.default === null ? [] : [`Default: \`${entry.tags.default}\`.`]),
    ...(origin === undefined || entry.origin === undefined
      ? []
      : [`Re-exported from [\`${entry.origin.moduleName}\`](${relativeLink(from, origin.path, origin.anchor)}).`]),
    ...entry.examples.flatMap((example) => [
      example.title === null ? "**Example**" : `**Example** (${example.title})`,
      ...(example.body === null ? [] : [example.body.trim()]),
      fence(example.code)
    ]),
    ...(entry.members.length === 0 ? [] : ["**Members**", entry.members.map(memberLine).join("\n")]),
    ...(api.see.length === 0 ? [] : ["**See also**", api.see.map((see) => seeLine(see, from, locate)).join("\n")])
  ]
  return [
    ...blocks.filter((block) => block !== ""),
    ...entry.children.flatMap((child) => renderEntry(child, level + 1, from, locate))
  ]
}

/** One module's reference page, before formatting. */
export const renderPage = (page: ModulePage, locate: Locate) => {
  const { docblock } = page
  const status = badges({
    category: null,
    since: docblock.tags.get("since") ?? null,
    stability: docblock.tags.get("stability") ?? null,
    deprecated: null,
    default: null
  })
  const blocks = [
    `# ${page.moduleName}`,
    docblock.body || page.summary || "",
    fence(page.importLine),
    status,
    [
      `[API reference](${relativeLink(page.path, "README.md")})`,
      `[Guides](${relativeLink(page.path, "../README.md")})`,
      ...(page.submodules.length === 0 ? [] : [`[Modules](#${page.submodulesAnchor})`]),
      ...page.categories.map(({ heading, anchor }) => `[${heading}](#${anchor})`)
    ].join(" · "),
    ...page.exportsAllFrom.map((moduleName) =>
      `Also exports everything from [\`${moduleName}\`](${relativeLink(page.path, pagePath(moduleName))}).`
    ),
    ...(page.submodules.length === 0 ? [] : [
      "## Modules",
      page.submodules.map((submodule) => {
        const name = submodule.moduleName === undefined
          ? `\`${submodule.name}\``
          : `[\`${submodule.name}\`](${relativeLink(page.path, pagePath(submodule.moduleName))})`
        return listItem(submodule.summary === undefined ? name : `${name}: ${submodule.summary}`)
      }).join("\n")
    ]),
    ...page.categories.flatMap((category) => [
      `## ${category.heading}`,
      ...category.entries.flatMap((entry) => renderEntry(entry, 3, page.path, locate))
    ])
  ]
  return `${blocks.filter((block) => block !== "").join("\n\n")}\n`
}
