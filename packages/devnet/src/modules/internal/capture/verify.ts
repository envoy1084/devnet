/**
 * The outcome of a call, to compare a capture with its source.
 *
 * @since 0.0.1
 */
import type { Address, Client, Hex } from "viem"

import { request } from "../../../viem/internal/request.ts"

/**
 * What a call returned, or the revert data it failed with.
 *
 * @since 0.0.1
 */
export interface Outcome {
  readonly status: "success" | "reverted"
  readonly data: string
}

const revertData = (error: unknown): string => {
  for (let cause = error; cause instanceof Error || (typeof cause === "object" && cause !== null);) {
    const data = (cause as { readonly data?: unknown }).data
    if (typeof data === "string") return data
    if (typeof data === "object" && data !== null && typeof (data as { readonly data?: unknown }).data === "string") {
      return (data as { readonly data: string }).data
    }
    cause = (cause as { readonly cause?: unknown }).cause
    if (cause === undefined) break
  }
  return "0x"
}

/**
 * Runs `call` with `eth_call` at the latest block and reports its outcome; a revert is an outcome, not a failure.
 *
 * @since 0.0.1
 */
export const outcomeOf = async (
  client: Client,
  call: {
    readonly to: Address
    readonly data: Hex
    readonly from?: Address | undefined
    readonly value?: bigint | undefined
  }
): Promise<Outcome> => {
  const request_ = {
    to: call.to,
    data: call.data,
    ...(call.from === undefined ? {} : { from: call.from }),
    ...(call.value === undefined ? {} : { value: `0x${call.value.toString(16)}` })
  }
  try {
    return { status: "success", data: await request<Hex>(client, "eth_call", [request_, "latest"]) }
  } catch (error) {
    return { status: "reverted", data: revertData(error) }
  }
}
