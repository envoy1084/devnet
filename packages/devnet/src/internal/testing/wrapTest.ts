/**
 * Wrapping test bodies so a failing test carries the devnet report. Vitest only accepts annotations while the body
 * runs, so the report is attached from inside it.
 *
 * @since 0.0.1
 */

// Hooks take their callback first and are not test bodies.
const hooks = new Set(["beforeEach", "afterEach", "beforeAll", "afterAll", "aroundEach", "aroundAll"])

/**
 * The part of Vitest's test context a report needs.
 */
interface ContextLike {
  readonly task: { readonly id: string }
  readonly signal?: AbortSignal | undefined
  readonly annotate: (message: string, type?: string) => Promise<unknown>
}

// Vitest 5's test context is a function object, not a plain object.
const isContext = (value: unknown): value is ContextLike =>
  (typeof value === "object" || typeof value === "function") && value !== null && "task" in value &&
  "annotate" in value

type Body = (...args: Array<unknown>) => unknown

/**
 * Wraps a Promise test body: `report(context, error)` runs when it throws (and, with `always`, when it passes, with
 * `undefined`), before the error is rethrown.
 *
 * @internal
 */
export const reportingBody = (
  report: (context: ContextLike, error: unknown) => Promise<void>,
  always: boolean
) =>
(body: Body): Body =>
  async function(this: unknown, ...args: Array<unknown>) {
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

/**
 * Wraps an Effect test body (one that returns an effect): `wrap(context, effect)` decorates the effect it returns.
 *
 * @internal
 */
export const effectBody = <E>(wrap: (context: ContextLike, effect: E) => E) => (body: Body): Body =>
  function(this: unknown, ...args: Array<unknown>) {
    const context = args.find(isContext)
    const effect = body.apply(this, args) as E
    return context === undefined ? effect : wrap(context, effect)
  }

/**
 * Returns `test` with every test body passed through `wrapBody`.
 *
 * **Details**
 *
 * Vitest finds a test's fixtures by reading its body's parameters from the source, so a wrapped body's `toString`
 * is the original's. Chained forms (`test.skip`, `test.for(…)`, `test.extend(…)`) are wrapped too; hooks are not.
 *
 * @internal
 */
export const wrapTest = <T extends object>(test: T, wrapBody: (body: Body) => Body): T => {
  const wrap = (body: Body) => {
    const wrapped = wrapBody(body)
    wrapped.toString = () => body.toString()
    return wrapped
  }
  const handler: ProxyHandler<Body> = {
    apply(target, thisArg, args: Array<unknown>) {
      const isTest = typeof args[0] === "string"
      const result = Reflect.apply(
        target,
        thisArg,
        isTest ? args.map((arg, index) => index > 0 && typeof arg === "function" ? wrap(arg as Body) : arg) : args
      )
      return typeof result === "function" ? new Proxy(result as Body, handler) : result
    },
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver)
      return typeof value === "function" && !hooks.has(String(key)) ? new Proxy(value as Body, handler) : value
    }
  }
  return new Proxy(test as never, handler) as T
}
