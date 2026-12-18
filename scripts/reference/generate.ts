import type { Model, Sources } from "./model.ts"
import { buildPage, compareNames, makeIndex } from "./pages.ts"
import type { Entry, ModulePage } from "./pages.ts"
import { renderReadme } from "./readme.ts"
import { type Location, renderPage } from "./render.ts"

const locations = (pages: ReadonlyArray<ModulePage>) => {
  const byId = new Map<string, Location>()
  const add = (page: ModulePage, entry: Entry) => {
    byId.set(entry.api.id, { path: page.path, anchor: entry.anchor })
    for (const child of entry.children) add(page, child)
  }
  for (const page of pages) {
    for (const category of page.categories) {
      for (const entry of category.entries) add(page, entry)
    }
  }
  return byId
}

/**
 * The reference as Markdown files by path relative to `ai-docs/reference/`: `README.md` and one page per module. The
 * output depends only on the model and sources, so the same input renders the same files.
 */
export const renderReference = (model: Model, sources: Sources): ReadonlyMap<string, string> => {
  const index = makeIndex(model, sources)
  const pages = [...model.files]
    .sort((left, right) => compareNames(left.imports.module, right.imports.module))
    .map((file) => buildPage(file, model, sources, index))
  const byId = locations(pages)
  const locate = (apiId: string) => byId.get(apiId)
  return new Map([
    ["README.md", renderReadme(pages)],
    ...pages.map((page) => [page.path, renderPage(page, locate)] as const)
  ])
}
