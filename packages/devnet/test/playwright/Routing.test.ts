import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { devnetAppEnv } from "devnet/playwright"
import { forward, sentinelChain } from "devnet/playwright/internal/routing"

const config = defineDevnet({ id: "routing", chains: { l1: ethereum(), opChain: ethereum({ chainId: 4242 }) } })

describe("rpc routing", () => {
  it("names every chain's sentinel URLs and chain id in the app environment", () => {
    assert.deepStrictEqual(devnetAppEnv(config, { prefix: "VITE" }), {
      VITE_DEVNET_L1_RPC_URL: "http://devnet.invalid/rpc/l1",
      VITE_DEVNET_L1_WS_URL: "ws://devnet.invalid/ws/l1",
      VITE_DEVNET_L1_CHAIN_ID: "31337",
      VITE_DEVNET_OP_CHAIN_RPC_URL: "http://devnet.invalid/rpc/opChain",
      VITE_DEVNET_OP_CHAIN_WS_URL: "ws://devnet.invalid/ws/opChain",
      VITE_DEVNET_OP_CHAIN_CHAIN_ID: "4242"
    })
    assert.strictEqual(sentinelChain("http://devnet.invalid/rpc/opChain", "rpc"), "opChain")
    assert.isUndefined(sentinelChain("http://example.com/rpc/l1", "rpc"))
    assert.isUndefined(sentinelChain("http://devnet.invalid/ws/l1", "rpc"))
  })

  it("names chains in the app environment like the env file does", () => {
    const edges = defineDevnet({ id: "routing-edges", chains: { l2_: ethereum({ chainId: 4243 }) } })
    assert.deepStrictEqual(devnetAppEnv(edges), {
      DEVNET_L2_RPC_URL: "http://devnet.invalid/rpc/l2_",
      DEVNET_L2_WS_URL: "ws://devnet.invalid/ws/l2_",
      DEVNET_L2_CHAIN_ID: "4243"
    })
  })

  it("forwards a routed request to the worker's chain", async () => {
    await using devnet = await createDevnet(config, { handleSignals: false })
    const chains = { l1: { rpcUrl: devnet.l1.rpcUrl }, opChain: { rpcUrl: devnet.opChain.rpcUrl } }
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] })

    const reply = await forward({ url: "http://devnet.invalid/rpc/opChain", method: "POST", body }, chains)
    assert.strictEqual(reply.status, 200)
    assert.strictEqual(JSON.parse(reply.body).result, "0x1092")
    assert.strictEqual(reply.headers["access-control-allow-origin"], "*")

    const preflight = await forward({ url: "http://devnet.invalid/rpc/l1", method: "OPTIONS", body: null }, chains)
    assert.strictEqual(preflight.status, 204)

    const unknown = await forward({ url: "http://devnet.invalid/rpc/nope", method: "POST", body }, chains)
    assert.strictEqual(unknown.status, 404)
    assert.include(unknown.body, "l1, opChain")
  })
})
