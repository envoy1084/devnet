/**
 * The `aa` module's options as its schema decodes them; their encoded form is part of the setup cache key.
 *
 * @since 0.0.1
 */
import * as Schema from "effect/Schema"

import { accountIds, entryPointVersions } from "./catalogue.ts"

const Policy = Schema.Struct({
  id: Schema.String,
  /** `"always"`, `"never"` or a function; a function is not part of the cache key (it cannot change setup). */
  sponsor: Schema.Unknown,
  senders: Schema.optionalKey(Schema.Array(Schema.String)),
  maxOps: Schema.optionalKey(Schema.Number)
})

const Paymaster = Schema.Struct({
  policies: Schema.optionalKey(Schema.Array(Policy)),
  erc20: Schema.optionalKey(Schema.Struct({
    tokens: Schema.Record(Schema.String, Schema.Struct({ address: Schema.String, exchangeRate: Schema.BigInt }))
  })),
  deposit: Schema.optionalKey(Schema.Struct({
    initial: Schema.optionalKey(Schema.BigInt),
    threshold: Schema.optionalKey(Schema.BigInt)
  })),
  validity: Schema.optionalKey(Schema.Struct({
    validAfter: Schema.optionalKey(Schema.Number),
    validUntil: Schema.optionalKey(Schema.Number)
  })),
  sponsor: Schema.optionalKey(Schema.Struct({ name: Schema.String, icon: Schema.optionalKey(Schema.String) }))
})

/** @internal */
export const Options = Schema.Struct({
  entryPoints: Schema.optionalKey(Schema.Array(Schema.Literals(entryPointVersions))),
  accounts: Schema.optionalKey(Schema.Array(Schema.Literals(accountIds))),
  /** `"dev"`, `"none"` or a `Bundler` declaration; checked when the module starts. */
  bundler: Schema.optionalKey(Schema.Unknown),
  paymaster: Schema.optionalKey(Schema.Union([Schema.Boolean, Paymaster])),
  staking: Schema.optionalKey(Schema.Struct({ factories: Schema.optionalKey(Schema.Boolean) }))
})

/** @internal */
export type Options = typeof Options.Type

/** @internal */
export type PaymasterOptions = typeof Paymaster.Type

/**
 * The paymaster options with defaults, or `undefined` when the paymaster is off.
 *
 * @internal
 */
export const paymasterOptions = (options: Options): PaymasterOptions | undefined =>
  options.paymaster === false ? undefined : options.paymaster === true || options.paymaster === undefined
    ? {}
    : options.paymaster

/** @internal */
export const defaultDeposit = BigInt(10) ** BigInt(21)

/** @internal */
export const defaultThreshold = BigInt(10) ** BigInt(19)
