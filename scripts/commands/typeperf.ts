import { Array as Arr, Console, Effect, FileSystem, Formatter, Order, Path, Schema } from "effect"
import { Command, Flag } from "effect/cli"

import { CheckFailed, SetupError } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

/** Compiler measurements tsgo prints with `--extendedDiagnostics`. */
export interface Metrics {
  readonly types: number
  readonly instantiations: number
  readonly memoryKb: number
  readonly checkMillis: number
}

/** One compiler error: the reported file and line, and the message with its continuation lines. */
export interface Diagnostic {
  readonly file: string
  readonly line: number
  readonly text: string
}

/** A `// devnet-expect: <text>` marker: the next line must produce an error containing `text`. */
export interface Expectation {
  readonly line: number
  readonly text: string
}

/** Per-fixture limits on the growth over the suite baseline. */
export interface Threshold {
  readonly types: number
  readonly instantiations: number
}

const metricPatterns = {
  types: /^Types:\s+(\d+)/m,
  instantiations: /^Instantiations:\s+(\d+)/m,
  memoryKb: /^Memory used:\s+(\d+)K/m,
  checkMillis: /^Check time:\s+([\d.]+)s/m
} as const

/** Reads the counters from tsgo's `--extendedDiagnostics` output; `undefined` when any is missing. */
export const parseMetrics = (output: string): Metrics | undefined => {
  const read = (pattern: RegExp) => {
    const match = pattern.exec(output)
    return match === null ? undefined : Number(match[1])
  }
  const types = read(metricPatterns.types)
  const instantiations = read(metricPatterns.instantiations)
  const memoryKb = read(metricPatterns.memoryKb)
  const checkSeconds = read(metricPatterns.checkMillis)
  if (types === undefined || instantiations === undefined || memoryKb === undefined || checkSeconds === undefined) {
    return undefined
  }
  return { types, instantiations, memoryKb, checkMillis: Math.round(checkSeconds * 1000) }
}

const diagnosticHeader = /^(.+?)\((\d+),\d+\): error (TS\d+: .*)$/
const metricLine = /^[A-Z][A-Za-z ]+:\s+[\d.]+/

/** Splits tsgo's `--pretty false` output into errors, keeping each error's continuation lines. */
export const parseDiagnostics = (output: string): ReadonlyArray<Diagnostic> => {
  const diagnostics: Array<{ file: string; line: number; lines: Array<string> }> = []
  for (const raw of output.split("\n")) {
    const header = diagnosticHeader.exec(raw)
    if (header !== null) {
      diagnostics.push({ file: header[1]!, line: Number(header[2]), lines: [header[3]!] })
      continue
    }
    const last = diagnostics.at(-1)
    if (last !== undefined && raw.trim() !== "" && !metricLine.test(raw)) last.lines.push(raw.trim())
  }
  return diagnostics.map(({ file, line, lines }) => ({ file, line, text: lines.join("\n") }))
}

const expectMarker = /\/\/ devnet-expect: (.+)$/

/** Finds `// devnet-expect:` markers; each applies to the line after it (1-based line numbers). */
export const parseExpectations = (source: string): ReadonlyArray<Expectation> =>
  source.split("\n").flatMap((line, index) => {
    const match = expectMarker.exec(line)
    return match === null ? [] : [{ line: index + 2, text: match[1]!.trim() }]
  })

/**
 * Checks that every expectation has an error on its line whose first three lines contain the text, and
 * that there is no error anywhere else.
 */
export const matchMessages = (
  file: string,
  expectations: ReadonlyArray<Expectation>,
  diagnostics: ReadonlyArray<Diagnostic>
): ReadonlyArray<string> => {
  const firstLines = (diagnostic: Diagnostic) => diagnostic.text.split("\n").slice(0, 3).join("\n")
  const missing = expectations.flatMap((expectation) =>
    diagnostics.some((d) => d.line === expectation.line && firstLines(d).includes(expectation.text))
      ? []
      : [`${file}:${expectation.line}: expected an error containing "${expectation.text}"`]
  )
  const stray = diagnostics.flatMap((d) =>
    expectations.some((expectation) => expectation.line === d.line)
      ? []
      : [`${file}:${d.line}: unexpected error ${d.text.split("\n")[0]}`]
  )
  return [...missing, ...stray]
}

/** Reports every limit a fixture exceeds, as one line per metric. */
export const compareBudget = (
  name: string,
  delta: Metrics,
  threshold: Threshold | undefined,
  maxCheckMillis: number | undefined
): ReadonlyArray<string> => {
  const problems: Array<string> = []
  if (threshold === undefined) {
    problems.push(`${name}: no threshold recorded; run \`pnpm typeperf --update\``)
  } else {
    if (delta.instantiations > threshold.instantiations) {
      problems.push(`${name}: instantiations +${delta.instantiations} exceeds +${threshold.instantiations}`)
    }
    if (delta.types > threshold.types) problems.push(`${name}: types +${delta.types} exceeds +${threshold.types}`)
  }
  if (maxCheckMillis !== undefined && delta.checkMillis > maxCheckMillis) {
    problems.push(`${name}: check time +${delta.checkMillis}ms exceeds +${maxCheckMillis}ms`)
  }
  return problems
}

/** Subtracts the suite baseline so a fixture is measured by what it adds. */
export const subtract = (fixture: Metrics, baseline: Metrics): Metrics => ({
  types: fixture.types - baseline.types,
  instantiations: fixture.instantiations - baseline.instantiations,
  memoryKb: fixture.memoryKb - baseline.memoryKb,
  checkMillis: Math.max(0, fixture.checkMillis - baseline.checkMillis)
})

/** Thresholds for `--update`: the measured growth plus 10% for compiler patch noise. */
export const updatedThreshold = (delta: Metrics): Threshold => ({
  types: Math.ceil((Math.max(delta.types, 0) * 11) / 10),
  instantiations: Math.ceil((Math.max(delta.instantiations, 0) * 11) / 10)
})

const Ratio = Schema.Struct({
  name: Schema.String,
  metric: Schema.Literals(["types", "instantiations"]),
  numerator: Schema.String,
  denominator: Schema.String,
  max: Schema.Number
})

const Config = Schema.Struct({
  suites: Schema.Record(
    Schema.String,
    Schema.Struct({
      kind: Schema.Literals(["budget", "messages"]),
      checkMillis: Schema.optional(Schema.Record(Schema.String, Schema.Number))
    })
  ),
  ratios: Schema.optional(Schema.Array(Ratio))
})

const ThresholdFile = Schema.Record(
  Schema.String,
  Schema.Struct({ types: Schema.Number, instantiations: Schema.Number })
)

/** Checks the measured ratios between fixtures (for example devnet's contract surface against plain viem). */
export const compareRatios = (
  ratios: ReadonlyArray<typeof Ratio.Type>,
  deltas: ReadonlyMap<string, Metrics>
): ReadonlyArray<string> =>
  ratios.flatMap((ratio) => {
    const numerator = deltas.get(ratio.numerator)
    const denominator = deltas.get(ratio.denominator)
    if (numerator === undefined || denominator === undefined) return []
    const value = numerator[ratio.metric] / Math.max(denominator[ratio.metric], 1)
    return value <= ratio.max
      ? []
      : [`${ratio.name}: ${ratio.metric} ratio ${value.toFixed(2)} exceeds ${ratio.max}`]
  })

const root = "packages/devnet/typeperf"

const run = Effect.fn("typeperf")(
  function*(selected: ReadonlyArray<string>, update: boolean) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const tools = yield* Tools
    const cwd = process.cwd()
    const base = path.join(cwd, root)

    const configText = yield* fs.readFileString(path.join(base, "config.json"))
    const config = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Config))(configText)
    const thresholdsFile = path.join(base, "thresholds.json")
    const thresholdsText = yield* fs.readFileString(thresholdsFile)
    const thresholds = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(ThresholdFile))(thresholdsText)

    const scratch = path.join(base, "tmp")
    yield* fs.makeDirectory(scratch, { recursive: true })

    const compile = Effect.fnUntraced(function*(suite: string, fixture: string) {
      const tsconfig = path.join(scratch, `${suite}-${fixture}.json`)
      yield* fs.writeFileString(
        tsconfig,
        Formatter.formatJson({
          extends: path.relative(scratch, path.join(cwd, "tsconfig.tests.json")),
          include: [],
          files: [path.relative(scratch, path.join(base, "suites", suite, `${fixture}.ts`))],
          compilerOptions: {
            noEmit: true,
            incremental: false,
            composite: false,
            declaration: false,
            declarationMap: false
          }
        })
      )
      return yield* tools.run(
        "pnpm",
        ["exec", "tsc", "-p", tsconfig, "--pretty", "false", "--extendedDiagnostics"],
        { cwd, acceptExitCodes: [0, 1, 2] }
      )
    })

    const problems: Array<string> = []
    const rows: Array<string> = []
    const deltas = new Map<string, Metrics>()
    const nextThresholds: Record<string, Threshold> = { ...thresholds }

    const suites = Object.entries(config.suites).filter(([name]) => selected.length === 0 || selected.includes(name))
    for (const [suite, settings] of suites) {
      const entries = yield* fs.readDirectory(path.join(base, "suites", suite))
      const files = Arr.sort(entries, Order.String)
      const fixtures = files.filter((file) => file.endsWith(".ts")).map((file) => file.slice(0, -3))

      if (settings.kind === "messages") {
        for (const fixture of fixtures) {
          const source = yield* fs.readFileString(path.join(base, "suites", suite, `${fixture}.ts`))
          const output = yield* compile(suite, fixture)
          const own = parseDiagnostics(output).filter((d) => d.file.endsWith(`${suite}/${fixture}.ts`))
          const others = parseDiagnostics(output).filter((d) => !d.file.endsWith(`${suite}/${fixture}.ts`))
          problems.push(...matchMessages(`${suite}/${fixture}.ts`, parseExpectations(source), own))
          problems.push(
            ...others.map((d) => `${suite}/${fixture}: error outside the fixture: ${d.file}:${d.line} ${d.text}`)
          )
          rows.push(`${suite}/${fixture}: ${parseExpectations(source).length} expectations`)
        }
        continue
      }

      const measure = Effect.fnUntraced(function*(fixture: string) {
        const output = yield* compile(suite, fixture)
        const errors = parseDiagnostics(output)
        if (errors.length > 0) {
          problems.push(...errors.map((d) => `${suite}/${fixture}: ${d.file}:${d.line} ${d.text.split("\n")[0]}`))
        }
        const metrics = parseMetrics(output)
        if (metrics === undefined) {
          return yield* SetupError.make({ message: `${suite}/${fixture}: tsgo printed no diagnostics counters` })
        }
        return metrics
      })

      const baseline = yield* measure("baseline")
      rows.push(`${suite}/baseline: types ${baseline.types}, instantiations ${baseline.instantiations}`)
      for (const fixture of fixtures.filter((f) => f !== "baseline")) {
        const name = `${suite}/${fixture}`
        const delta = subtract(yield* measure(fixture), baseline)
        deltas.set(name, delta)
        rows.push(
          `${name}: +${delta.types} types, +${delta.instantiations} instantiations, +${delta.memoryKb}K, +${delta.checkMillis}ms`
        )
        if (update) nextThresholds[name] = updatedThreshold(delta)
        else problems.push(...compareBudget(name, delta, thresholds[name], settings.checkMillis?.[fixture]))
      }
    }

    problems.push(...compareRatios(config.ratios ?? [], deltas))
    yield* Console.log(rows.join("\n"))
    if (update) {
      yield* fs.writeFileString(thresholdsFile, `${Formatter.formatJson(nextThresholds, { space: 2 })}\n`)
      yield* Console.log(`typeperf: thresholds updated (${Object.keys(nextThresholds).length} fixtures)`)
    }
    if (problems.length > 0) return yield* CheckFailed.make({ check: "typeperf", problems })
    return yield* Console.log("typeperf: ok")
  },
  Effect.catchTag("PlatformError", (cause) => SetupError.make({ message: String(cause) })),
  Effect.catchTag("SchemaError", (cause) => SetupError.make({ message: String(cause) }))
)

export const typeperf = Command.make(
  "typeperf",
  {
    suite: Flag.String("suite").pipe(
      Flag.atLeast(0),
      Flag.withDescription("Only run these suites (repeatable); default: every suite in config.json")
    ),
    update: Flag.Boolean("update").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Rewrite thresholds.json from the measured growth plus 10%")
    )
  },
  ({ suite, update }) => run(suite, update)
).pipe(Command.withDescription("Measure the compile cost of devnet's declaration types and check their error messages"))
