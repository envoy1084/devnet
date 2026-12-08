/**
 * Matching assertion arguments: deep equality that knows bigints and compares addresses case-insensitively, with a
 * predicate allowed wherever a value is.
 *
 * @since 0.0.1
 */

import type { Abi, ContractEventArgsFromTopics, ContractEventName } from "viem"

/**
 * An expected value, or a predicate on the actual one.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Arg<T> = T | ((value: T) => boolean)

/**
 * Arguments to match position by position, each a value or a predicate.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ArgsTuple<T> = T extends ReadonlyArray<unknown> ? { readonly [I in keyof T]: Arg<T[I]> } : never

/**
 * An event's decoded arguments, by name.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type EventArgs<abi extends Abi, name extends ContractEventName<abi>> = ContractEventArgsFromTopics<abi, name>

const address = /^0x[0-9a-fA-F]{40}$/

/**
 * Whether `actual` matches `expected`: a function is a predicate on the value, addresses match in any case, arrays and
 * objects match field by field.
 *
 * @internal
 */
export const matches = (actual: unknown, expected: unknown): boolean => {
  if (typeof expected === "function") return Boolean((expected as (value: unknown) => unknown)(actual))
  if (typeof expected === "string" && typeof actual === "string" && address.test(expected) && address.test(actual)) {
    return expected.toLowerCase() === actual.toLowerCase()
  }
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length &&
      expected.every((item, index) => matches(actual[index], item))
  }
  if (typeof expected === "object" && expected !== null) {
    if (typeof actual !== "object" || actual === null) return false
    return Object.entries(expected).every(([key, value]) => matches((actual as Record<string, unknown>)[key], value))
  }
  return Object.is(actual, expected)
}

/**
 * A value as an assertion message shows it: bigints as numbers, predicates as `<predicate>`.
 *
 * @internal
 */
export const render = (value: unknown): string => {
  if (typeof value === "bigint") return `${value}n`
  if (typeof value === "function") return "<predicate>"
  if (Array.isArray(value)) return `[${value.map(render).join(", ")}]`
  if (typeof value === "object" && value !== null) {
    return `{ ${Object.entries(value).map(([key, field]) => `${key}: ${render(field)}`).join(", ")} }`
  }
  return typeof value === "string" ? JSON.stringify(value) : String(value)
}
