/**
 * Running a capture's read script on the fork: every `eth_call` it sends becomes a sample, the slots and code it reads
 * directly join the prestate, and the CCIP-Read gateway answers it gets are recorded.
 *
 * @since 0.0.1
 */
import {
  type Address,
  type Client,
  createPublicClient,
  custom,
  type EIP1193RequestFn,
  type Hex,
  pad,
  type PublicClient,
  type Transport
} from "viem"
import { ccipRequest } from "viem/utils"

import type { GatewayAnswer } from "./gateways.ts"
import type { TracerResult } from "./prestate.ts"

/**
 * What a read script gets: a client of the fork that records what it reads, its transport (to build another client
 * on, such as an SDK's), and the `ccipRead` option that records gateway answers for such a client.
 *
 * @since 0.0.1
 */
export interface ReadContext {
  readonly client: PublicClient
  readonly transport: Transport
  readonly ccipRead: { readonly request: (parameters: Parameters<typeof ccipRequest>[0]) => Promise<Hex> }
}

/**
 * A call a read script made, as a capture sample.
 *
 * @since 0.0.1
 */
export interface ReadCall {
  readonly label: string
  readonly to: Address
  readonly data: Hex
  readonly from?: Address | undefined
  readonly value?: bigint | undefined
}

interface CallParameters {
  readonly to?: Address | null | undefined
  readonly data?: Hex | undefined
  readonly input?: Hex | undefined
  readonly from?: Address | undefined
  readonly value?: Hex | undefined
}

/**
 * Runs `script` against the fork at `fork` and returns the calls it made, the state it read directly, and (with
 * `recordAnswers`) the gateway answers it got.
 *
 * **Details**
 *
 * A call with a state override, or without `to` (a deployless call), is not a sample: its trace would not be the
 * state the copy needs. Calls are kept once each, in the order they were first sent.
 *
 * @since 0.0.1
 */
export const record = async (
  fork: Client,
  script: (context: ReadContext) => unknown,
  recordAnswers: boolean
): Promise<{
  readonly calls: ReadonlyArray<ReadCall>
  readonly direct: ReadonlyArray<TracerResult>
  readonly answers: ReadonlyArray<GatewayAnswer>
}> => {
  const calls = new Map<string, ReadCall>()
  const direct: Array<TracerResult> = []
  const answers = new Map<string, GatewayAnswer>()

  // viem's `request` is generic over every RPC method; this one watches reads on their way through.
  const request = (async (args: { readonly method: string; readonly params?: ReadonlyArray<unknown> }) => {
    const params = args.params ?? []
    // Before the request: a call that reverts (an `OffchainLookup`, say) is a sample too.
    if (args.method === "eth_call" && params[2] === undefined) {
      const call = params[0] as CallParameters
      const data = call.data ?? call.input ?? "0x"
      if (call.to !== undefined && call.to !== null) {
        const key = `${call.to.toLowerCase()}:${data}:${call.from ?? ""}:${call.value ?? ""}`
        if (!calls.has(key)) {
          calls.set(key, {
            label: `read ${calls.size + 1} (${data.slice(0, 10)} to ${call.to})`,
            to: call.to,
            data,
            ...(call.from === undefined ? {} : { from: call.from }),
            ...(call.value === undefined ? {} : { value: BigInt(call.value) })
          })
        }
      }
    }
    const result = await fork.request(args as never)
    if (args.method === "eth_getStorageAt") {
      const [address, slot] = params as readonly [Address, Hex]
      direct.push({ [address]: { storage: { [pad(slot, { size: 32 })]: result as Hex } } })
    }
    if (args.method === "eth_getCode" && result !== "0x") {
      direct.push({ [params[0] as Address]: { code: result as Hex } })
    }
    return result
  }) as EIP1193RequestFn

  const ccipRead = {
    request: async (parameters: Parameters<typeof ccipRequest>[0]) => {
      const response = await ccipRequest(parameters)
      if (recordAnswers) {
        const { data, sender, urls } = parameters
        answers.set(`${sender.toLowerCase()}:${data}`, { sender, data, urls: [...urls], response })
      }
      return response
    }
  }
  const transport = custom({ request })
  await script({ client: createPublicClient({ transport, ccipRead }), transport, ccipRead })
  return { calls: [...calls.values()], direct, answers: [...answers.values()] }
}
