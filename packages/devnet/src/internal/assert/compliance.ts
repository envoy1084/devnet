/**
 * Asserting a user operation keeps to ERC-7562's validation rules, with the dev bundler's full validation.
 *
 * @since 0.0.1
 */
import type { Address } from "viem"
import type { UserOperation } from "viem/account-abstraction"

import type { ValidationReport } from "../../effect/DevBundler.ts"
import { DevnetAssertionError } from "./fail.ts"

/**
 * What validates like the dev bundler: `createDevBundler`'s handle, or `devnet.<chain>.aa.bundler` of the dev bundler.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Validator {
  readonly validate: (
    userOperation: UserOperation,
    options: { readonly entryPoint: Address }
  ) => Promise<ValidationReport>
}

/**
 * Asserts full validation finds no violation; returns the report.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpCompliant = async (
  bundler: Validator,
  userOperation: UserOperation,
  options: { readonly entryPoint: Address }
): Promise<ValidationReport> => {
  const report = await bundler.validate(userOperation, options)
  if (report.ok) return report
  const found = report.violations.map((violation) => violation.message)
  throw new DevnetAssertionError({
    assertion: "userOpCompliant",
    message: `expected no ERC-7562 violations, got ${found.length}:\n${found.map((line) => `  - ${line}`).join("\n")}`,
    actual: found,
    expected: []
  })
}
