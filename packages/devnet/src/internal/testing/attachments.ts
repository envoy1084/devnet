/**
 * The devnet report attached to a failing test: the decoded revert, the deepest frame of the trace, the slot's log
 * lines and the JSON-RPC calls since the test began, redacted.
 *
 * @since 0.0.1
 */
import * as Crypto from "node:crypto"
import * as Fs from "node:fs"
import * as Path from "node:path"
import type { Client } from "viem"

import { deepestRevert, formatTrace, getTrace } from "../../viem/actions/tracing.ts"
import { type DecodedRevert, decodeRevert } from "../../viem/decode.ts"
import { redactText } from "../../viem/internal/redact.ts"
import type { RpcLog } from "../../viem/rpcLog.ts"

const traceLines = 80
const logLines = 200
const rpcEntries = 50

interface ChainLike {
  readonly name: string
  readonly client: Client
  readonly transport: { readonly rpcLog: RpcLog }
}

/**
 * Where a test began: the last RPC entry of each chain and the size of the slot's log file.
 *
 * @internal
 */
export interface Cursor {
  readonly rpc: ReadonlyMap<string, number>
  readonly logOffset: number
}

const sizeOf = (file: string | undefined) => {
  if (file === undefined) return 0
  try {
    return Fs.statSync(file).size
  } catch {
    return 0
  }
}

/**
 * The cursor of a test that begins now.
 *
 * @internal
 */
export const cursorOf = (chains: ReadonlyArray<ChainLike>, logFile: string | undefined): Cursor => ({
  rpc: new Map(chains.map((chain) => [chain.name, chain.transport.rpcLog.entries().at(-1)?.id ?? -1])),
  logOffset: sizeOf(logFile)
})

const json = (value: unknown) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v))

const describeRevert = (revert: DecodedRevert): string => {
  switch (revert.kind) {
    case "custom":
      return `${revert.contract === undefined ? "" : `${revert.contract}.`}${revert.errorName}(${
        revert.args.map(json).join(", ")
      })`
    case "reason":
      return `Error(${json(revert.reason)})`
    case "panic":
      return `Panic(${revert.code}): ${revert.description}`
    case "unknown":
      return `undecoded revert data ${revert.data}`
    case "empty":
      return "revert without data"
  }
}

// A `DevnetError` keeps the viem error under its reason, which `getTrace` (following `cause`) does not look into.
const traceIn = (error: unknown): ReturnType<typeof getTrace> => {
  const found = getTrace(error)
  if (found !== undefined || typeof error !== "object" || error === null || !("reason" in error)) return found
  return traceIn(error.reason)
}

const tail = (lines: ReadonlyArray<string>, count: number) =>
  lines.length > count ? [`… ${lines.length - count} earlier line(s)`, ...lines.slice(-count)] : lines

const logsSince = (file: string | undefined, offset: number): ReadonlyArray<string> => {
  if (file === undefined) return []
  try {
    const content = Fs.readFileSync(file)
    return content.subarray(offset).toString("utf8").split("\n").filter((line) => line.length > 0)
  } catch {
    return []
  }
}

/**
 * The report for a failed test, as text. Every part is bounded: 80 trace lines, 200 log lines per process, 50 calls
 * per chain.
 *
 * @internal
 */
export const buildReport = async (parameters: {
  readonly error: unknown
  readonly chains: ReadonlyArray<ChainLike>
  readonly cursor: Cursor
  readonly logFile: string | undefined
}): Promise<string> => {
  const sections: Array<string> = []
  for (const chain of parameters.chains) {
    const revert = await decodeRevert(parameters.error, { client: chain.client }).catch(() => undefined)
    if (revert === undefined) continue
    sections.push(`revert (${chain.name}): ${describeRevert(revert)}`)
    break
  }
  const trace = traceIn(parameters.error)
  if (trace !== undefined) {
    const frame = deepestRevert(trace) ?? trace
    sections.push(["trace (deepest reverting frame):", ...tail(formatTrace(frame).split("\n"), traceLines)].join("\n"))
  }
  // Each process's lines are tailed on their own: anvil logs every request, which would crowd a bundler's lines out.
  const bySource = new Map<string, Array<string>>()
  for (const line of logsSince(parameters.logFile, parameters.cursor.logOffset)) {
    const source = /^\[[^\]]*\]/.exec(line)?.[0] ?? ""
    const lines = bySource.get(source)
    if (lines === undefined) bySource.set(source, [line])
    else lines.push(line)
  }
  if (bySource.size > 0) {
    sections.push(
      ["logs since the test began:", ...[...bySource.values()].flatMap((lines) => tail(lines, logLines))].join("\n")
    )
  }
  for (const chain of parameters.chains) {
    const since = parameters.cursor.rpc.get(chain.name) ?? -1
    const calls = chain.transport.rpcLog.entries().filter((entry) => entry.id > since).map((entry) =>
      `${entry.method} ${entry.params} → ${entry.outcome}${
        entry.error === undefined ? "" : ` (${entry.error.message})`
      } ${entry.durationMs} ms`
    )
    if (calls.length > 0) sections.push([`rpc (${chain.name}):`, ...tail(calls, rpcEntries)].join("\n"))
  }
  return redactText([], ["devnet report", ...sections].join("\n\n"))
}

/**
 * Writes the report of a failure Vitest takes no annotation for (a hook, a timeout) to
 * `<reportsDir>/<file>/<test>.log`, and says where on stderr.
 *
 * @internal
 */
export const writeReportFile = (
  reportsDir: string,
  test: { readonly file: string | undefined; readonly name: string },
  report: string
): void => {
  const file = Path.join(
    reportsDir,
    (test.file ?? "unknown").replace(/[^\w.-]+/g, "_"),
    `${test.name.replace(/[^\w.-]+/g, "_")}.log`
  )
  Fs.mkdirSync(Path.dirname(file), { recursive: true })
  // Written aside and renamed into place: a rename replaces a symlink at `file` instead of writing through it.
  const temporary = `${file}.${process.pid}.${Crypto.randomUUID()}.tmp`
  Fs.writeFileSync(temporary, report, { flag: "wx" })
  Fs.renameSync(temporary, file)
  process.stderr.write(`devnet: the report of "${test.name}" is in ${file}\n`)
}
