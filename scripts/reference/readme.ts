import { listItem } from "./markdown.ts"
import type { ModulePage } from "./pages.ts"
import { compareNames } from "./pages.ts"

const groups: ReadonlyArray<
  { readonly title: string; readonly root: string; readonly includes: (name: string) => boolean }
> = [
  { title: "Promise API", root: "devnet", includes: (name) => name === "devnet" || name.startsWith("devnet/promise/") },
  { title: "Effect API", root: "devnet/effect", includes: (name) => name.startsWith("devnet/effect") },
  { title: "viem", root: "devnet/viem", includes: (name) => name.startsWith("devnet/viem") },
  { title: "Vitest", root: "devnet/vitest", includes: (name) => name.startsWith("devnet/vitest") },
  { title: "Playwright", root: "devnet/playwright", includes: (name) => name.startsWith("devnet/playwright") },
  { title: "Modules", root: "devnet/modules", includes: (name) => name.startsWith("devnet/modules/") },
  { title: "Other entry points", root: "", includes: () => true }
]

const pageLine = (page: ModulePage) => {
  const stability = page.docblock.tags.get("stability")
  const parts = [
    `[\`${page.moduleName}\`](${page.path})`,
    page.summary === undefined ? undefined : `: ${page.summary}`,
    stability === undefined ? undefined : ` Stability: ${stability}.`
  ]
  return listItem(parts.filter((part) => part !== undefined).join(""))
}

/** `README.md`: the entry points by group, each with its summary and stability. */
export const renderReadme = (pages: ReadonlyArray<ModulePage>) => {
  const remaining = new Set(pages)
  const sections = groups.flatMap((group) => {
    const members = [...remaining].filter((page) => group.includes(page.moduleName))
    for (const page of members) remaining.delete(page)
    if (members.length === 0) return []
    const ordered = members.sort((left, right) =>
      left.moduleName === group.root
        ? -1
        : right.moduleName === group.root
        ? 1
        : compareNames(left.moduleName, right.moduleName)
    )
    return [`## ${group.title}`, ordered.map(pageLine).join("\n")]
  })
  return [
    "# API reference",
    "Look up a module by its import path. Each page includes the exported types and values, with links to the original declaration for re-exports.",
    "For examples that combine several modules, see the [devnet guides](../README.md).",
    "This reference is generated from TSDoc. Regenerate with `node scripts/bin.ts docs-reference`.",
    ...sections
  ].join("\n\n") + "\n"
}
