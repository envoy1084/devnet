import type { Api, Model, SourceFile } from "../../reference/model.ts"

// A small package shaped like the real `.data/jsdocs.json`: a module with categories, a namespace, members and a
// type/value name collision; the package root re-exporting from it without docs; an `export * as` barrel; and an
// entry point re-exporting a type from an internal file the model does not cover.

const devnetModule = `/**
 * A devnet: several chains, declared once, started together.
 *
 * **Example** (Declaring a devnet)
 *
 * \`\`\`ts import.meta.vitest
 * import { Devnet } from "devnet/effect"
 *
 * Devnet.make("local")
 * \`\`\`
 *
 * @stability unstable
 * @since 0.0.1
 */

/**
 * A devnet declaration.
 *
 * @category models
 */
export interface Devnet<Id extends string> {
  /** The devnet's identifier. */
  readonly identifier: Id
  readonly chains: ReadonlyArray<string>
}

/** @category models */
export type Manifest = { readonly fingerprint: string }

/** @category schemas */
export const Manifest: Schema.Codec<Manifest> = Schema.Struct({
  fingerprint: Schema.String
})

/** @category constructors */
export const make = <Id extends string>(id: Id): Devnet<Id> => ({ identifier: id, chains: [] })

export declare namespace Devnet {
  /** @category models */
  export type Any = Devnet<string>
}

/** @category errors */
export class DeclarationError extends Error {
  readonly reason: string
  constructor(reason: string) {
    super(reason)
    this.reason = reason
  }
  get summary(): string {
    return \`declaration: \${this.reason}\`
  }
}
`

const rootModule = `/**
 * Local blockchain environments for viem: the Promise API. Nothing here needs Effect.
 *
 * @stability unstable
 * @since 0.0.1
 */

export {
  /**
   * @category models
   * @since 0.0.1
   */
  type Devnet
} from "./effect/Devnet.ts"

export * from "./effect/Errors.ts"
`

const barrel = `/**
 * @stability unstable
 * @since 0.0.1
 */

export * as Devnet from "./Devnet.ts"
`

const assertModule = `/**
 * Assertions on a viem client.
 *
 * @stability stable
 * @since 0.0.1
 */
export {
  /** @category models */
  type CallLike
} from "./internal/assert/match.ts"
`

const internalMatch = `import type { Address } from "viem"

/** What a revert assertion calls. */
export type CallLike = {
  readonly to: Address
  readonly data?: string | undefined
}
`

const errorsModule = `/**
 * Errors raised while managing a devnet.
 *
 * @stability unstable
 * @since 0.0.1
 */
`

export const sources: ReadonlyMap<string, string> = new Map([
  ["packages/devnet/src/effect/Devnet.ts", devnetModule],
  ["packages/devnet/src/effect/Errors.ts", errorsModule],
  ["packages/devnet/src/effect/index.ts", barrel],
  ["packages/devnet/src/index.ts", rootModule],
  ["packages/devnet/src/assert.ts", assertModule],
  ["packages/devnet/src/internal/assert/match.ts", internalMatch]
])

const rangeOf = (file: string, snippet: string): readonly [number, number] => {
  const text = sources.get(file)!
  const start = text.indexOf(snippet)
  if (start === -1) throw new Error(`${snippet} is not in ${file}`)
  return [start, start + snippet.length]
}

const description = (short: string | null) => ({ short, whenToUse: null, details: null, gotchas: null })

const api = (
  fields: Pick<Api, "kind" | "moduleName" | "apiName"> & {
    readonly file: string
    readonly snippet: string
    readonly bucket?: Api["bucket"]
    readonly signature?: string
    readonly short?: string | null
    readonly category?: string | null
    readonly parent?: string
    readonly examples?: Api["examples"]
  }
): Api => ({
  id: `${fields.kind}:${fields.bucket ?? "none"}:${fields.moduleName}.${fields.apiName}`,
  kind: fields.kind,
  moduleName: fields.moduleName,
  apiName: fields.apiName,
  localName: fields.apiName.split(".").at(-1)!,
  signature: fields.signature ?? null,
  parentApiName: fields.parent ?? null,
  bucket: fields.bucket ?? null,
  memberPath: fields.kind === "member" ? [fields.apiName.split(".").at(-1)!] : [],
  source: { file: fields.file, range: rangeOf(fields.file, fields.snippet) },
  description: description(fields.short ?? null),
  examples: fields.examples ?? [],
  tags: { category: fields.category ?? null, since: "0.0.1", stability: "unstable", deprecated: null, default: null },
  see: [],
  importGuidance: null
})

const devnetFile = "packages/devnet/src/effect/Devnet.ts"
const effectModule = "devnet/effect/Devnet"

const file = (path: string, module: string, raw: string | null): SourceFile => ({
  file: path,
  imports: { module },
  moduleJSDoc: raw === null ? null : { raw }
})

export const model: Model = {
  files: [
    file(devnetFile, effectModule, devnetModule.slice(0, devnetModule.indexOf("*/") + 2)),
    file("packages/devnet/src/effect/Errors.ts", "devnet/effect/Errors", errorsModule.trim()),
    file("packages/devnet/src/effect/index.ts", "devnet/effect", null),
    file("packages/devnet/src/index.ts", "devnet", null),
    file("packages/devnet/src/assert.ts", "devnet/assert", assertModule.slice(0, assertModule.indexOf("*/") + 2))
  ],
  apis: [
    api({
      kind: "root-declaration",
      moduleName: effectModule,
      apiName: "Devnet",
      bucket: "type",
      file: devnetFile,
      snippet: devnetModule.slice(devnetModule.indexOf("export interface"), devnetModule.indexOf("}\n") + 1),
      short: "A devnet declaration.",
      category: "models"
    }),
    api({
      kind: "member",
      moduleName: effectModule,
      apiName: "Devnet.identifier",
      parent: "Devnet",
      file: devnetFile,
      snippet: "readonly identifier: Id",
      short: " The devnet's identifier."
    }),
    api({
      kind: "root-declaration",
      moduleName: effectModule,
      apiName: "Manifest",
      bucket: "type",
      file: devnetFile,
      snippet: "export type Manifest = { readonly fingerprint: string }",
      short: "A running devnet, described for another process.",
      category: "models"
    }),
    api({
      kind: "root-declaration",
      moduleName: effectModule,
      apiName: "Manifest",
      bucket: "value",
      file: devnetFile,
      snippet: "Manifest: Schema.Codec<Manifest> = Schema.Struct({\n  fingerprint: Schema.String\n})",
      short: "The manifest schema.",
      category: "schemas"
    }),
    api({
      kind: "root-declaration",
      moduleName: effectModule,
      apiName: "make",
      bucket: "value",
      file: devnetFile,
      snippet: "make",
      signature: "declare function make<Id extends string>(id: Id): Devnet<Id>",
      short: "Starts a declaration.",
      category: "constructors",
      examples: [{ title: "A local devnet", body: null, code: "Devnet.make(\"local\")" }]
    }),
    api({
      kind: "namespace",
      moduleName: effectModule,
      apiName: "Devnet",
      file: devnetFile,
      snippet: devnetModule.slice(
        devnetModule.indexOf("export declare namespace"),
        devnetModule.indexOf("}\n\n/** @category errors") + 1
      ),
      short: "Type-level helpers for `Devnet`."
    }),
    api({
      kind: "namespace-declaration",
      moduleName: effectModule,
      apiName: "Devnet.Any",
      bucket: "type",
      parent: "Devnet",
      file: devnetFile,
      snippet: "export type Any = Devnet<string>",
      short: "Any devnet declaration.",
      category: "models"
    }),
    api({
      kind: "root-declaration",
      moduleName: effectModule,
      apiName: "DeclarationError",
      bucket: "value",
      file: devnetFile,
      snippet: devnetModule.slice(devnetModule.indexOf("export class"), devnetModule.lastIndexOf("}") + 1),
      short: "A declaration that breaks a naming rule.",
      category: "errors"
    }),
    api({
      kind: "root-declaration",
      moduleName: "devnet",
      apiName: "Devnet",
      bucket: "type",
      file: "packages/devnet/src/index.ts",
      snippet: "type Devnet",
      short: "",
      category: "models"
    }),
    api({
      kind: "namespace",
      moduleName: "devnet/effect",
      apiName: "Devnet",
      file: "packages/devnet/src/effect/index.ts",
      snippet: "export * as Devnet from \"./Devnet.ts\"",
      short: ""
    }),
    api({
      kind: "root-declaration",
      moduleName: "devnet/assert",
      apiName: "CallLike",
      bucket: "type",
      file: "packages/devnet/src/assert.ts",
      snippet: "type CallLike",
      short: "What a revert assertion calls.",
      category: "models"
    })
  ]
}
