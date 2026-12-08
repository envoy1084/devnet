/** The parts of `effect-kit-jsdocs`'s `.data/jsdocs.json` the reference generator reads. */

export interface Description {
  readonly short: string | null
  readonly whenToUse: string | null
  readonly details: string | null
  readonly gotchas: string | null
}

export interface Example {
  readonly title: string | null
  readonly body: string | null
  readonly code: string
}

export interface Tags {
  readonly category: string | null
  readonly since: string | null
  readonly stability: string | null
  readonly deprecated: string | null
  readonly default: string | null
}

export interface SeeLink {
  readonly target: string
  readonly resolution: { readonly _tag: string; readonly apiId?: string | undefined }
}

export interface See {
  readonly text: string
  readonly links: ReadonlyArray<SeeLink>
}

export interface ImportGuidance {
  readonly style: string
  readonly importDeclaration: string
  readonly usage: string
}

export type ApiKind = "root-declaration" | "member" | "namespace" | "namespace-declaration"

export interface Api {
  readonly id: string
  readonly kind: ApiKind
  readonly moduleName: string
  readonly apiName: string
  readonly localName: string
  readonly signature: string | null
  readonly parentApiName: string | null
  readonly bucket: "type" | "value" | null
  readonly memberPath: ReadonlyArray<string>
  readonly source: { readonly file: string; readonly range: readonly [number, number] }
  readonly description: Description
  readonly examples: ReadonlyArray<Example>
  readonly tags: Tags
  readonly see: ReadonlyArray<See>
  readonly importGuidance: ImportGuidance | null
}

export interface SourceFile {
  readonly file: string
  readonly imports: { readonly module: string }
  /** Absent when the tool finds no module comment. */
  readonly moduleJSDoc?: { readonly raw: string } | null | undefined
}

export interface Model {
  readonly files: ReadonlyArray<SourceFile>
  readonly apis: ReadonlyArray<Api>
}

/** Source text by repository-relative path (`packages/devnet/src/index.ts`). */
export type Sources = ReadonlyMap<string, string>
