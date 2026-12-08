/**
 * Full validation: `simulateValidation` traced by the collector, its result decoded from the trace, and ERC-7562's
 * rules over the phases. One `debug_traceCall` replaces the `eth_call` of EntryPoint-only validation.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Client, getAddress, type Hex, numberToHex } from "viem"

import type { ValidationReport, Violation } from "../../../DevBundler.ts"
import { factoryOf, type Operation, paymasterOf } from "../codec.ts"
import type { EntryPoint } from "../entryPoints.ts"
import type { BundlerRpcError } from "../errors.ts"
import { request } from "../node.ts"
import {
  decodeValidation,
  simulationCall,
  simulationOverride,
  type StakeInfo,
  type StateOverride,
  validationArgs,
  type ValidationResult
} from "../simulation.ts"
import { collect, type Collector, structClient } from "./collector.ts"
import { associatedContracts, evaluate } from "./rules.ts"
import { type Entity, validationTrace, visitedAddresses } from "./trace.ts"

/**
 * How full validation runs: the collector, what counts as staked, and the precompiles validation may call.
 *
 * @internal
 */
export interface Compliance {
  readonly collector: Collector
  readonly minStake: bigint
  readonly minUnstakeDelay: bigint
  readonly precompiles: ReadonlySet<bigint>
  /** The node's URL, for the struct logger's own client. */
  readonly url: string | undefined
}

/**
 * A traced validation: the EntryPoint's result, what the rules found, and the report the Effect and Promise APIs
 * return.
 *
 * @internal
 */
export interface Checked {
  readonly result: ValidationResult
  readonly violations: ReadonlyArray<Violation>
  readonly report: ValidationReport
  readonly staked: { readonly account: boolean; readonly factory: boolean; readonly paymaster: boolean }
  /** Contracts whose storage associated with the sender or a staked entity the validation used (STO-041). */
  readonly associated: ReadonlyArray<Hex>
  /** What each phase visited, whose code must not change before the bundle (COD-010). */
  readonly visited: ReadonlyArray<{ readonly entity: Entity; readonly address: Hex }>
}

// The ERC-7562 precompiles: 0x01–0x11 and P256VERIFY (0x100), where the chain has them.
const accepted = new Set([...Array.from({ length: 0x11 }, (_, index) => BigInt(index + 1)), BigInt(0x100)])

/**
 * The precompiles validation may call on the chain: those `eth_config` lists that ERC-7562 accepts (0x01–0x0a when
 * the node has no `eth_config`).
 *
 * @internal
 */
export const chainPrecompiles = (client: Client): Effect.Effect<ReadonlySet<bigint>> =>
  request<{ readonly current?: { readonly precompiles?: Readonly<Record<string, Hex>> } }>(client, "eth_config").pipe(
    Effect.map((config) =>
      new Set(
        Object.values(config.current?.precompiles ?? {})
          .map((address) => BigInt(address))
          .filter((address) => accepted.has(address))
      ) as ReadonlySet<bigint>
    ),
    Effect.orElseSucceed(() => new Set(Array.from({ length: 0x0a }, (_, index) => BigInt(index + 1))))
  )

const isStaked = (info: StakeInfo, compliance: Compliance) =>
  info.stake >= compliance.minStake && info.unstakeDelaySec >= compliance.minUnstakeDelay

/**
 * Traces and checks `op`'s validation, after `queued` ops of its sender, optionally at a later block `time`.
 *
 * @internal
 */
export const checkValidation = (
  client: Client,
  entryPoint: EntryPoint,
  op: Operation,
  compliance: Compliance,
  options: {
    readonly queued?: ReadonlyArray<Operation> | undefined
    readonly stateOverride?: StateOverride | undefined
    readonly time?: bigint | undefined
  } = {}
): Effect.Effect<Checked, BundlerRpcError> =>
  Effect.gen(function*() {
    const args = validationArgs(entryPoint, op, options.queued)
    const override = { ...(yield* simulationOverride(client, entryPoint)), ...options.stateOverride }
    const tracer = compliance.collector === "struct" && compliance.url !== undefined
      ? structClient(compliance.url)
      : client
    const raw = yield* collect(tracer, simulationCall(entryPoint, "simulateValidation", args), {
      collector: compliance.collector,
      stateOverride: override,
      time: options.time === undefined ? undefined : numberToHex(options.time)
    })
    const result = yield* decodeValidation(entryPoint, args, {
      status: raw.reverted ? "reverted" : "success",
      data: raw.output
    })
    const factory = factoryOf(op)
    const paymaster = paymasterOf(op)
    const staked = {
      account: isStaked(result.senderInfo, compliance),
      factory: factory !== undefined && isStaked(result.factoryInfo, compliance),
      paymaster: paymaster !== undefined && isStaked(result.paymasterInfo, compliance)
    }
    const trace = validationTrace(raw, entryPoint.address)
    const context = {
      entryPoint: entryPoint.address.toLowerCase() as Hex,
      sender: op.sender.toLowerCase() as Hex,
      factory,
      paymaster,
      staked,
      senderExists: factory === undefined,
      precompiles: compliance.precompiles,
      paymasterContext: result.paymasterContext
    }
    const violations = evaluate(trace, context)
    const entity = (role: "account" | "factory" | "paymaster", address: Hex, info: StakeInfo) => ({
      role,
      address: getAddress(address),
      staked: staked[role],
      stake: info.stake,
      unstakeDelaySec: info.unstakeDelaySec
    })
    return {
      result,
      violations,
      staked,
      associated: associatedContracts(trace, context),
      visited: visitedAddresses(trace),
      report: {
        ok: violations.length === 0,
        violations,
        entities: [
          entity("account", op.sender.toLowerCase() as Hex, result.senderInfo),
          ...(factory === undefined ? [] : [entity("factory", factory, result.factoryInfo)]),
          ...(paymaster === undefined ? [] : [entity("paymaster", paymaster, result.paymasterInfo)])
        ],
        validAfter: result.validAfter,
        validUntil: result.validUntil,
        trace: { collector: compliance.collector, steps: raw.steps, bytes: JSON.stringify(raw).length }
      }
    }
  })
