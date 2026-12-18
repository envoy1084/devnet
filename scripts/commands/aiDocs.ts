import * as Path from "node:path"

import { Console, Effect, FileSystem } from "effect"
import { Command, Flag } from "effect/cli"
import { globSync } from "glob"

import { CheckFailed, SetupError } from "../errors.ts"
import { fence } from "../reference/markdown.ts"

const example = (file: string, source: string) => {
  const match = /^\/\*\*\s*\* @title ([^\n]+)\n([\s\S]*?)\*\/\s*([\s\S]+)$/.exec(source)
  if (!match) return SetupError.make({ message: `Expected a leading @title in ${file}` })
  const description = match[2]!.replace(/^ *\* ?/gm, "").trim()
  if (!file.startsWith("0")) return Effect.succeed(`- [${match[1]}](./${file}) ${description.replaceAll("\n", " ")}`)
  return Effect.succeed([`## ${match[1]}`, description, fence(match[3]!)].filter(Boolean).join("\n\n"))
}

const section = Effect.fn("aiDocs.section")(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const read = (file: string) => fs.readFileString(Path.join(directory, file))
  const index = yield* read("index.md")
  const metadata = /^---\ntitle: "(.+)"\ndescription: "(.+)"\n---\s*/.exec(index)
  if (!metadata) return yield* SetupError.make({ message: `Expected title and description in ${directory}/index.md` })
  const [, title, description] = metadata
  const topics = globSync("[0-9]*/index.md", { cwd: directory, posix: true }).sort()
  const links: Array<string> = []
  for (const topic of topics) {
    const heading = /^# (.+)/.exec(yield* read(topic))?.[1]
    if (!heading) return yield* SetupError.make({ message: `Expected a heading in ${directory}/${topic}` })
    links.push(`- [${heading}](./${topic})`)
  }
  const blocks = [`# ${title}`, index.slice(metadata[0].length).trim(), links.join("\n")]
  for (const file of globSync("[0-9]*.ts", { cwd: directory }).sort()) {
    blocks.push(yield* example(file, yield* read(file)))
  }
  return { title, description, markdown: blocks.filter(Boolean).join("\n\n") + "\n" }
})

export const generateAiDocs = Effect.fn("aiDocs.generate")(function*(
  root: string,
  options: { readonly check: boolean; readonly pack: boolean }
) {
  const fs = yield* FileSystem.FileSystem
  const source = Path.join(root, "ai-docs")
  const src = Path.join(source, "src")
  const intro = yield* fs.readFileString(Path.join(src, "index.md"))
  const generated = new Map<string, string>()
  const guides: Array<string> = []
  for (const folder of globSync("[0-9]*", { cwd: src }).sort()) {
    const guide = yield* section(Path.join(src, folder))
    const file = `ai-docs/src/${folder}/LLMS.md`
    guides.push(`- **[${guide.title}](./${file})** ${guide.description}`)
    generated.set(file, guide.markdown)
  }
  const header = intro.trim().replaceAll("](../", "](./ai-docs/")
  generated.set("LLMS.md", `${header}\n\n## Guides\n\n${guides.join("\n")}\n`)
  const problems: Array<string> = []
  for (const [file, content] of generated) {
    const target = Path.join(root, file)
    if (options.check || options.pack) {
      if (!(yield* fs.exists(target)) || (yield* fs.readFileString(target)) !== content) {
        problems.push(`${file} is missing or stale. Run pnpm ai-docgen`)
      }
    } else {
      yield* fs.writeFileString(target, content)
    }
  }
  if (problems.length > 0) return yield* CheckFailed.make({ check: "ai-docgen", problems })
  if (!options.pack) return

  const pkg = Path.join(root, "packages/devnet")
  const output = Path.join(pkg, "ai-docs")
  yield* fs.remove(output, { recursive: true, force: true })
  const files = globSync(["README.md", "package.json", "tsconfig.json", "reference/**/*.md", "src/**/*.{md,ts}"], {
    cwd: source
  })
  for (const file of files) {
    const dest = Path.join(output, file)
    yield* fs.makeDirectory(Path.dirname(dest), { recursive: true })
    yield* fs.copyFile(Path.join(source, file), dest)
  }
  for (const name of ["AGENTS.md", "CLAUDE.md"]) {
    yield* fs.copyFile(Path.join(root, "LLMS.md"), Path.join(pkg, name))
  }
})

export const aiDocs = Command.make("ai-docgen", {
  check: Flag.Boolean("check").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Check the generated guides without writing them")
  ),
  pack: Flag.Boolean("pack").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Verify the guides and copy the documentation into devnet")
  )
}, (options) => generateAiDocs(process.cwd(), options).pipe(Effect.andThen(Console.log("ai-docgen: ok"))))
  .pipe(Command.withDescription("Generate the devnet guides from ai-docs/src"))
