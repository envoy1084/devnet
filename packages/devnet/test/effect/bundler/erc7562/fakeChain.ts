import * as Effect from "effect/Effect"
import * as Ref from "effect/Ref"
import { createClient, custom, numberToHex, pad, toHex } from "viem"

/**
 * The chain the full-mode hooks read, without a node: a clock the test moves (block 1 at `now`), and an EntryPoint
 * deposit that covers anything.
 */
export const fakeChain = (now: Ref.Ref<bigint>) =>
  createClient({
    transport: custom({
      request: async ({ method }) => {
        if (method === "eth_getBlockByNumber") {
          const time = Effect.runSync(Ref.get(now))
          return { number: "0x1", timestamp: numberToHex(time), baseFeePerGas: "0x1", gasLimit: "0x1c9c380" }
        }
        if (method === "eth_call") return pad(toHex(BigInt(10) ** BigInt(30)))
        throw new Error(`unexpected ${method}`)
      }
    })
  })
