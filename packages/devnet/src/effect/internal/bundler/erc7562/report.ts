/**
 * A validation report through JSON-RPC: `devnet_validateUserOperation` answers with its quantities as hex, and the
 * `aa` module's bundler reads them back.
 *
 * @since 0.0.1
 */
import type { Address } from "viem"

import type { ValidationReport } from "../../../DevBundler.ts"

type Quantity = string | bigint

interface ReportJson extends Omit<ValidationReport, "entities" | "validAfter" | "validUntil"> {
  readonly entities: ReadonlyArray<{
    readonly role: ValidationReport["entities"][number]["role"]
    readonly address: Address
    readonly staked: boolean
    readonly stake: Quantity
    readonly unstakeDelaySec: Quantity
  }>
  readonly validAfter: Quantity
  readonly validUntil: Quantity
}

/**
 * The report a `devnet_validateUserOperation` answer carries.
 *
 * @internal
 */
export const reportFromJson = (json: unknown): ValidationReport => {
  const report = json as ReportJson
  return {
    ...report,
    entities: report.entities.map((entity) => ({
      ...entity,
      stake: BigInt(entity.stake),
      unstakeDelaySec: BigInt(entity.unstakeDelaySec)
    })),
    validAfter: BigInt(report.validAfter),
    validUntil: BigInt(report.validUntil)
  }
}
