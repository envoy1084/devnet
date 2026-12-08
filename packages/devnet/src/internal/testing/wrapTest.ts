/**
 * Wrapping test bodies so a failing test carries the devnet report. Vitest only accepts annotations while the body
 * runs, so the report is attached from inside it.
 *
 * @since 0.0.1
 */

// Hooks take their callback first and are not test bodies.
const hooks = new Set(["beforeEach", "afterEach", "beforeAll", "afterAll", "aroundEach", "aroundAll"])

interface ContextLike {
  readonly task: { readonly id: string }
  readonly annotate: (message: string, type?: string) => Promise<unknown>
}

// Vitest 5's test context is a function object, not a plain object.
const isContext = (value: unknown): value is ContextLike =>
  (typeof value === "object" || typeof value === "function") && value !== null && "task" in value &&
  "annotate" in value

/**
 * Returns `test` with every body wrapped: `report(context, error)` runs when the body throws (and, with `always`,
 * when it passes, with `undefined`), before the error is rethrown.
 *
 * **Details**
 *
 * Vitest finds a test's fixtures by reading its body's parameters from the source, so the wrapper's `toString` is
 * the body's. Chained forms (`test.skip`, `test.for(…)`, `test.extend(…)`) are wrapped too.
 *
 * @internal
 */
export const wrapTest = <T extends object>(
  test: T,
  report: (context: ContextLike, error: unknown) => Promise<void>,
  always: boolean
): T => {
  const wrapBody = (body: (...args: Array<unknown>) => unknown) => {
    const wrapped = async function(this: unknown, ...args: Array<unknown>) {
      const context = args.find(isContext)
      try {
        const result = await body.apply(this, args)
        if (always && context !== undefined) await report(context, undefined)
        return result
      } catch (error) {
        if (context !== undefined) await report(context, error)
        throw error
      }
    }
    wrapped.toString = () => body.toString()
    return wrapped
  }
  const handler: ProxyHandler<(...args: Array<unknown>) => unknown> = {
    apply(target, thisArg, args: Array<unknown>) {
      const isTest = typeof args[0] === "string"
      const result = Reflect.apply(
        target,
        thisArg,
        isTest
          ? args.map((arg, index) =>
            index > 0 && typeof arg === "function" ? wrapBody(arg as (...args: Array<unknown>) => unknown) : arg
          )
          : args
      )
      return typeof result === "function" ? new Proxy(result as never, handler) : result
    },
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver)
      return typeof value === "function" && !hooks.has(String(key)) ? new Proxy(value as never, handler) : value
    }
  }
  return new Proxy(test as never, handler) as T
}
