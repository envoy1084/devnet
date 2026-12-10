/**
 * Errors as terminal lines: the message, each cause below it and the output of a process that crashed, with every
 * URL reduced to its host so an RPC URL's API key never reaches the output.
 *
 * @since 0.0.1
 */
import { shortUrl } from "../viem/internal/redact.ts"

const urlPattern = /\b(?:https?|wss?):\/\/[^\s"'<>)]+/g

const shorten = (text: string) => text.replace(urlPattern, (url) => shortUrl(url))

interface Link {
  readonly reason?: {
    readonly cause?: unknown
    readonly process?: string
    readonly outputTail?: ReadonlyArray<string>
    readonly lastOutput?: ReadonlyArray<string>
  }
  readonly cause?: unknown
}

// The error and its causes, through a `DevnetError`'s reason; bounded, since a cause chain may loop.
const chainOf = (error: unknown): ReadonlyArray<unknown> => {
  const chain: Array<unknown> = []
  let current = error
  while (current !== undefined && current !== null && !chain.includes(current) && chain.length < 6) {
    chain.push(current)
    const next = current as Link
    current = next.reason?.cause ?? next.cause
  }
  return chain
}

/**
 * An error as lines for the terminal: its message and each cause below it.
 *
 * @internal
 */
export const formatError = (error: unknown): ReadonlyArray<string> => {
  const lines: Array<string> = []
  for (const current of chainOf(error)) {
    const message = current instanceof Error ? current.message : String(current)
    const first = shorten(message.split("\n")[0]!)
    if (!lines.some((line) => line.endsWith(first))) {
      lines.push(lines.length === 0 ? `devnet: ${first}` : `  caused by: ${first}`)
    }
  }
  return lines
}

/**
 * `formatError`'s lines, then the last output of the first process in the cause chain that crashed or never became
 * ready.
 *
 * @internal
 */
export const formatFailure = (error: unknown): ReadonlyArray<string> => {
  const reason = chainOf(error).map((link) => (link as Link).reason).find((reason) =>
    (reason?.outputTail ?? reason?.lastOutput ?? []).length > 0
  )
  const output = reason?.outputTail ?? reason?.lastOutput ?? []
  if (output.length === 0) return formatError(error)
  return [
    ...formatError(error),
    `  last output of ${reason?.process ?? "the process"}:`,
    ...output.map((line) => `    ${shorten(line)}`)
  ]
}
