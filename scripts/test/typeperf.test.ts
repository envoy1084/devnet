import { assert, describe, it } from "@effect/vitest"

import {
  compareBudget,
  compareRatios,
  matchMessages,
  parseDiagnostics,
  parseExpectations,
  parseMetrics,
  subtract,
  updatedThreshold
} from "../commands/typeperf.ts"

const tsgoOutput =
  `packages/devnet/typeperf/suites/messages/reserved.ts(4,3): error TS2322: Type '{ name: string; }' is not assignable to type '{ readonly name: DevnetTypeError<"devnet: chain name \\"snapshot\\" is reserved">; }'.
  Types of property 'name' are incompatible.
    Type 'string' is not assignable to type 'DevnetTypeError<"devnet: chain name \\"snapshot\\" is reserved">'.
packages/devnet/typeperf/suites/messages/reserved.ts(9,1): error TS2304: Cannot find name 'oops'.
Files:             194
Lines:          116683
Identifiers:     90847
Symbols:         62673
Types:             350
Instantiations:   1024
Memory used:    51428K
Memory allocs:  118219
Config time:    0.000s
Parse time:     0.021s
Bind time:      0.007s
Check time:     0.008s
Emit time:      0.000s
Total time:     0.039s
`

describe("parseMetrics", () => {
  it("reads the counters tsgo prints", () => {
    assert.deepStrictEqual(parseMetrics(tsgoOutput), {
      types: 350,
      instantiations: 1024,
      memoryKb: 51428,
      checkMillis: 8
    })
  })

  it("is undefined without counters", () => {
    assert.isUndefined(parseMetrics("error TS5083: Cannot read file"))
  })
})

describe("parseDiagnostics", () => {
  it("keeps continuation lines with their error and stops at the counters", () => {
    const diagnostics = parseDiagnostics(tsgoOutput)
    assert.strictEqual(diagnostics.length, 2)
    assert.strictEqual(diagnostics[0]!.line, 4)
    assert.isTrue(diagnostics[0]!.text.includes("Types of property 'name' are incompatible."))
    assert.strictEqual(diagnostics[1]!.text, "TS2304: Cannot find name 'oops'.")
  })
})

describe("matchMessages", () => {
  const source = [
    "const a = 1",
    "// devnet-expect: chain name \\\"snapshot\\\" is reserved",
    "",
    "export const b = 2"
  ].join("\n")

  it("reads markers as applying to the next line", () => {
    assert.deepStrictEqual(parseExpectations("x\n// devnet-expect: boom\ny"), [{ line: 3, text: "boom" }])
  })

  it("passes when every expectation is met and fails on stray errors", () => {
    const expectations = [{ line: 4, text: "is reserved" }]
    const problems = matchMessages("messages/reserved.ts", expectations, parseDiagnostics(tsgoOutput))
    assert.deepStrictEqual(problems, ["messages/reserved.ts:9: unexpected error TS2304: Cannot find name 'oops'."])
    assert.strictEqual(parseExpectations(source)[0]!.line, 3)
  })

  it("reports an expectation with no matching error", () => {
    const problems = matchMessages("messages/x.ts", [{ line: 2, text: "missing" }], [])
    assert.deepStrictEqual(problems, ["messages/x.ts:2: expected an error containing \"missing\""])
  })
})

describe("budgets", () => {
  const baseline = { types: 100, instantiations: 1000, memoryKb: 10, checkMillis: 5 }
  const fixture = { types: 150, instantiations: 4000, memoryKb: 20, checkMillis: 30 }

  it("measures growth over the baseline", () => {
    assert.deepStrictEqual(subtract(fixture, baseline), {
      types: 50,
      instantiations: 3000,
      memoryKb: 10,
      checkMillis: 25
    })
  })

  it("adds 10% headroom on update", () => {
    assert.deepStrictEqual(updatedThreshold({ types: 50, instantiations: 3000, memoryKb: 0, checkMillis: 0 }), {
      types: 55,
      instantiations: 3300
    })
  })

  it("reports each exceeded limit", () => {
    const delta = subtract(fixture, baseline)
    assert.deepStrictEqual(compareBudget("declaration/small", delta, { types: 40, instantiations: 3000 }, 20), [
      "declaration/small: types +50 exceeds +40",
      "declaration/small: check time +25ms exceeds +20ms"
    ])
    assert.deepStrictEqual(compareBudget("declaration/new", delta, undefined, undefined), [
      "declaration/new: no threshold recorded; run `pnpm typeperf --update`"
    ])
  })

  it("checks ratios between fixtures", () => {
    const deltas = new Map([
      ["abis/devnetSurface", { types: 0, instantiations: 1400, memoryKb: 0, checkMillis: 0 }],
      ["abis/viemBaseline", { types: 0, instantiations: 1000, memoryKb: 0, checkMillis: 0 }]
    ])
    const ratio = {
      name: "devnet over viem",
      metric: "instantiations" as const,
      numerator: "abis/devnetSurface",
      denominator: "abis/viemBaseline",
      max: 1.3
    }
    assert.deepStrictEqual(compareRatios([ratio], deltas), ["devnet over viem: instantiations ratio 1.40 exceeds 1.3"])
    assert.deepStrictEqual(compareRatios([{ ...ratio, max: 1.5 }], deltas), [])
  })
})
