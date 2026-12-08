import {
  type ClientFor,
  createDevnetClient,
  devnetActions,
  type DevnetRpcSchema,
  type DevnetTransport,
  localChain,
  opDevnetActions,
  tempoDevnetActions,
  type TransportHandle
} from "devnet/viem"
import { describe, expect, it } from "tstyche"
import { createTestClient, erc20Abi, publicActions, rpcSchema, walletActions } from "viem"
import { mainnet, optimism } from "viem/chains"
import { publicActionsL1, publicActionsL2, walletActionsL1, walletActionsL2 } from "viem/op-stack"
import { tempoActions } from "viem/tempo"
import { tempoLocalnet } from "viem/tempo/chains"

declare const transport: DevnetTransport
const op = localChain(optimism, { id: 901, rpcUrl: "http://127.0.0.1:8545" })
const l1 = localChain(mainnet, { id: 31337, rpcUrl: "http://127.0.0.1:8546" })
const tempo = localChain(tempoLocalnet, { id: 4242, rpcUrl: "http://127.0.0.1:8547" })
const holder = "0x0000000000000000000000000000000000000001"

// The compositions viem infers without any cast, one per family, to check the factory's single cast against.
const base = <const chain extends typeof op | typeof l1 | typeof tempo>(chain: chain) =>
  createTestClient({
    mode: "anvil",
    chain,
    transport,
    rpcSchema: rpcSchema<DevnetRpcSchema>(),
    cacheTime: 0,
    pollingInterval: 50
  })
    .extend(publicActions)
    .extend(walletActions)
    .extend(devnetActions())
const inferredEthereum = base(l1)
const inferredOp = base(op).extend(publicActionsL2()).extend(walletActionsL2()).extend(opDevnetActions())
const inferredL1 = base(l1).extend(publicActionsL1()).extend(walletActionsL1())
const inferredTempo = base(tempo).extend(tempoActions()).extend(tempoDevnetActions())

describe("createDevnetClient", () => {
  it("returns the type table's client, which matches viem's own composition for every family", () => {
    expect(inferredEthereum).type.toBeAssignableTo<ClientFor<"ethereum", false, typeof l1>>()
    expect<ClientFor<"ethereum", false, typeof l1>>().type.toBeAssignableTo<typeof inferredEthereum>()
    expect(inferredOp).type.toBeAssignableTo<ClientFor<"opStack", false, typeof op>>()
    expect<ClientFor<"opStack", false, typeof op>>().type.toBeAssignableTo<typeof inferredOp>()
    expect(inferredL1).type.toBeAssignableTo<ClientFor<"ethereum", true, typeof l1>>()
    expect<ClientFor<"ethereum", true, typeof l1>>().type.toBeAssignableTo<typeof inferredL1>()
    expect(inferredTempo).type.toBeAssignableTo<ClientFor<"tempo", false, typeof tempo>>()
    expect<ClientFor<"tempo", false, typeof tempo>>().type.toBeAssignableTo<typeof inferredTempo>()
  })

  it("extending the client keeps every action", () => {
    const extended = createDevnetClient({ chain: op, transport, family: "opStack" }).extend(() => ({ extra: 1 }))

    expect(extended).type.toHaveProperty("getBlockNumber")
    expect(extended).type.toHaveProperty("estimateL1Gas")
    expect(extended).type.toHaveProperty("devnet")
    expect(extended.extra).type.toBe<1>()
  })

  it("keeps the chain id literal and the transport handle typed", () => {
    const client = createDevnetClient({ chain: op, transport, family: "opStack" })

    expect(client.chain.id).type.toBe<901>()
    expect(client.mode).type.toBe<"anvil">()
    expect(client.transport.devnet).type.toBe<TransportHandle>()
  })

  it("infers contract reads from the ABI", () => {
    const client = createDevnetClient({ chain: l1, transport })

    expect(client.readContract({ address: holder, abi: erc20Abi, functionName: "balanceOf", args: [holder] })).type
      .toBe<
        Promise<bigint>
      >()
    expect(client.readContract).type.not.toBeCallableWith({ address: holder, abi: erc20Abi, functionName: "nope" })
  })

  it("adds OP Stack actions to OP families and L1 actions to settlement chains only", () => {
    expect(createDevnetClient({ chain: op, transport, family: "base" })).type.toHaveProperty("estimateL1Gas")
    expect(createDevnetClient({ chain: l1, transport })).type.not.toHaveProperty("estimateL1Gas")
    expect(createDevnetClient({ chain: l1, transport, l1: true })).type.toHaveProperty("depositTransaction")
    expect(createDevnetClient({ chain: l1, transport })).type.not.toHaveProperty("depositTransaction")
  })

  it("adds Tempo actions and client.devnet.tempo to Tempo clients only", () => {
    const tempoClient = createDevnetClient({ chain: tempo, transport, family: "tempo" })
    const ethereumClient = createDevnetClient({ chain: l1, transport })

    expect(tempoClient).type.toHaveProperty("faucet")
    expect(tempoClient.devnet).type.toHaveProperty("tempo")
    expect(ethereumClient.devnet).type.not.toHaveProperty("tempo")
  })
})
