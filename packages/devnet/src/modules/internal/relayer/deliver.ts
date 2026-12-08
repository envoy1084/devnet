/**
 * Executing delivery plans on a destination chain: raw transactions, relayer-signed calls, impersonated calls with a
 * storage bracket, anvil admin methods and sequences. A reverted transaction fails with its decoded revert.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import {
  decodeErrorResult,
  formatTransactionReceipt,
  type Hex,
  parseAbi,
  type PrivateKeyAccount,
  type RpcTransactionReceipt,
  type TransactionReceipt
} from "viem"
import { waitForTransactionReceipt } from "viem/actions"

import type * as Chain from "../../../effect/Chain.ts"
import * as DevnetError from "../../../effect/DevnetError.ts"
import type * as Route from "../../../effect/Route.ts"

/**
 * Where a plan is executed.
 *
 * @internal
 */
export interface Target {
  readonly route: string
  readonly messageId: Hex
  readonly destination: Chain.Handle
  readonly relayer: PrivateKeyAccount
  readonly timeoutMillis: number
}

const failed = (
  target: Target,
  detail: string,
  extra?: Partial<ConstructorParameters<typeof DevnetError.RelayFailed>[0]>
) =>
  new DevnetError.DevnetError({
    module: "Relayer",
    method: "deliver",
    chain: target.destination.name,
    reason: new DevnetError.RelayFailed({
      route: target.route,
      messageId: target.messageId,
      phase: "deliver",
      detail,
      ...extra
    })
  })

const errorAbi = parseAbi(["error Error(string)", "error Panic(uint256)"])

interface Frame {
  readonly error?: string
  readonly output?: Hex
  readonly calls?: ReadonlyArray<Frame>
}

// The deepest call that failed, from the call tracer: its output is the revert data.
const deepestFailure = (frame: Frame): Frame | undefined => {
  for (const call of frame.calls ?? []) {
    const inner = deepestFailure(call)
    if (inner !== undefined) return inner
  }
  return frame.error === undefined ? undefined : frame
}

const reverted = (target: Target, receipt: TransactionReceipt) =>
  Effect.flatMap(
    Effect.orElseSucceed(
      target.destination.use((client) =>
        client.request({
          method: "debug_traceTransaction",
          params: [receipt.transactionHash, { tracer: "callTracer" }]
        } as never) as Promise<Frame>
      ),
      (): Frame => ({})
    ),
    (trace) => {
      const frame = deepestFailure(trace) ?? trace
      const data = frame.output !== undefined && frame.output.length >= 10 ? frame.output : undefined
      return Effect.fail(
        failed(target, `transaction ${receipt.transactionHash} reverted`, { revert: decodeRevert(data) })
      )
    }
  )

const confirm = (target: Target, hash: Hex) =>
  target.destination.use((client) =>
    waitForTransactionReceipt(client, { hash, pollingInterval: 50, timeout: target.timeoutMillis })
  ).pipe(
    Effect.mapError((cause) => failed(target, `no receipt for ${hash}`, { cause })),
    Effect.flatMap((receipt) => receipt.status === "success" ? Effect.succeed(receipt) : reverted(target, receipt))
  )

// The revert data a node returned with an error (a refused estimate or call), from the error's cause chain.
const revertData = (error: unknown): Hex | undefined => {
  for (
    let current = error as { readonly data?: unknown; readonly cause?: unknown } | undefined;
    current !== undefined;
  ) {
    if (typeof current.data === "string" && /^0x[0-9a-fA-F]{8}/.test(current.data)) return current.data as Hex
    current = current.cause as typeof current
  }
  return undefined
}

const decodeRevert = (data: Hex | undefined) => {
  if (data === undefined) return undefined
  try {
    const result = decodeErrorResult({ abi: errorAbi, data })
    return { selector: data.slice(0, 10), data, name: result.errorName, args: result.args }
  } catch {
    return { selector: data.slice(0, 10), data }
  }
}

const call = <A>(target: Target, what: string, f: (client: Chain.Handle["client"]) => Promise<A>) =>
  target.destination.use(f).pipe(
    Effect.mapError((cause) =>
      failed(target, `${what} failed: ${cause.message}`, { cause, revert: decodeRevert(revertData(cause)) })
    )
  )

const write = (target: Target, writes: ReadonlyArray<Route.StorageWrite>) =>
  Effect.forEach(
    writes,
    (entry) =>
      call(target, "a storage write", (client) =>
        client.setStorageAt({ address: entry.address, index: entry.slot, value: entry.value })),
    { discard: true }
  )

const impersonated = Effect.fnUntraced(function*(target: Target, plan: Route.Impersonated) {
  yield* write(target, plan.storage?.before ?? [])
  const block = yield* call(target, "reading the head", (client) => client.getBlock())
  // The impersonated account is funded for gas, and the unused funding is taken back, so its balance moves only by
  // what the call itself does.
  const fee = (block.baseFeePerGas ?? BigInt(0)) * BigInt(2) + BigInt(1)
  const gas = plan.gas ??
    (yield* call(
      target,
      "estimating gas",
      (client) => client.estimateGas({ account: plan.from, to: plan.to, data: plan.data, value: plan.value })
    ))
  const funding = gas * fee
  yield* call(target, "funding gas", (client) => client.devnet.addBalance({ address: plan.from, value: funding }))
  const receipt = yield* Effect.gen(function*() {
    yield* call(target, "impersonating", (client) => client.impersonateAccount({ address: plan.from }))
    const hash = yield* call(target, "the impersonated call", (client) =>
      client.sendTransaction({
        account: plan.from,
        to: plan.to,
        data: plan.data,
        value: plan.value,
        gas,
        maxFeePerGas: fee,
        maxPriorityFeePerGas: BigInt(0),
        chain: null
      }))
    return yield* confirm(target, hash)
  }).pipe(
    Effect.ensuring(
      Effect.ignore(
        call(target, "stopping the impersonation", (client) => client.stopImpersonatingAccount({ address: plan.from }))
      )
    ),
    Effect.ensuring(Effect.ignore(write(target, plan.storage?.after ?? [])))
  )
  const leftover = funding - receipt.gasUsed * receipt.effectiveGasPrice
  const balance = yield* call(target, "reading a balance", (client) => client.getBalance({ address: plan.from }))
  yield* call(
    target,
    "taking back the gas funding",
    (client) => client.setBalance({ address: plan.from, value: balance - leftover })
  )
  return receipt
})

/**
 * Executes a plan on the destination; the receipt of its last transaction (none for an admin-only plan).
 *
 * @internal
 */
export const execute = (
  target: Target,
  plan: Route.DeliveryPlan
): Effect.Effect<TransactionReceipt | undefined, DevnetError.DevnetError> => {
  switch (plan._tag) {
    case "RawTransaction":
      return call(
        target,
        "sending the raw transaction",
        (client) =>
          client.request({ method: "eth_sendRawTransactionSync", params: [plan.serialized] } as never) as Promise<
            RpcTransactionReceipt
          >
      ).pipe(
        Effect.map(formatTransactionReceipt),
        Effect.flatMap((receipt) => receipt.status === "success" ? Effect.succeed(receipt) : reverted(target, receipt))
      )
    case "Call":
      return Effect.flatMap(
        call(target, "the relayer's call", (client) =>
          client.sendTransaction({
            account: target.relayer,
            to: plan.to,
            data: plan.data,
            value: plan.value,
            gas: plan.gas,
            accessList: plan.accessList,
            chain: null
          })),
        (hash) => confirm(target, hash)
      )
    case "Impersonated":
      return impersonated(target, plan)
    case "Admin":
      return Effect.as(
        call(target, plan.method, (client) => client.request({ method: plan.method, params: plan.params } as never)),
        undefined
      )
    case "Sequence":
      return Effect.reduce(
        plan.plans,
        (): TransactionReceipt | undefined => undefined,
        (last, inner) => Effect.map(execute(target, inner), (receipt) => receipt ?? last)
      )
  }
}
