import {
  createDevnetClient,
  type DevnetTransport,
  type ImpersonatedAccount,
  localChain,
  type SendReturnType
} from "devnet/viem"
import { describe, expect, it } from "tstyche"
import type { Address, Block, Hex, JsonRpcAccount, PrivateKeyAccount, TransactionReceipt } from "viem"
import { foundry, optimism } from "viem/chains"
import { tempoLocalnet } from "viem/tempo/chains"

declare const transport: DevnetTransport
declare const account: PrivateKeyAccount
const holder: Address = "0x0000000000000000000000000000000000000001"
const l1 = localChain(foundry, { id: 31337, rpcUrl: "http://127.0.0.1:8545" })
const op = localChain(optimism, { id: 901, rpcUrl: "http://127.0.0.1:8546" })
const tempo = localChain(tempoLocalnet, { id: 4242, rpcUrl: "http://127.0.0.1:8547" })

describe("client.devnet", () => {
  it("keeps the client's chain and account next to the actions", () => {
    const client = createDevnetClient({ chain: op, transport, family: "opStack", account })

    expect(client.chain.id).type.toBe<901>()
    expect(client.account).type.toBe<PrivateKeyAccount>()
    expect(client.devnet.mineDetailed()).type.toBe<Promise<ReadonlyArray<Block>>>()
    expect(client.devnet.getIntervalMining()).type.toBe<Promise<number | null>>()
  })

  it("an impersonated account is a json-rpc account that can be disposed", () => {
    const client = createDevnetClient({ chain: l1, transport })

    expect(client.devnet.impersonate({ address: holder })).type.toBe<Promise<ImpersonatedAccount>>()
    expect<ImpersonatedAccount>().type.toBeAssignableTo<JsonRpcAccount & AsyncDisposable>()
  })

  it("rejects missing and mistyped parameters", () => {
    const client = createDevnetClient({ chain: l1, transport })

    expect(client.devnet.dealErc20).type.not.toBeCallableWith({ token: holder, amount: BigInt(1) })
    expect(client.devnet.addBalance).type.not.toBeCallableWith({ address: holder, value: 1 })
    expect(client.devnet.dumpState()).type.toBe<Promise<Hex>>()
  })

  it("send takes viem's transaction fields and the mining mode", () => {
    const client = createDevnetClient({ chain: l1, transport, account })

    expect(client.devnet.send({ to: holder, value: BigInt(1), mine: "now" })).type.toBe<Promise<SendReturnType>>()
    expect(client.devnet.send).type.not.toBeCallableWith({ to: holder, mine: "later" })
  })

  it("has the tempo namespace on Tempo clients only", () => {
    const ethereum = createDevnetClient({ chain: l1, transport })
    const tempoClient = createDevnetClient({ chain: tempo, transport, family: "tempo" })

    expect(tempoClient.devnet.tempo.getLatest).type.toBeCallableWith()
    expect(ethereum.devnet).type.not.toHaveProperty("tempo")
  })

  it("has injectDeposit on OP Stack clients only", () => {
    const ethereum = createDevnetClient({ chain: l1, transport })
    const opClient = createDevnetClient({ chain: op, transport, family: "opStack" })

    expect(opClient.devnet.injectDeposit({
      sourceHash: "0x00",
      from: holder,
      to: null,
      mint: BigInt(1),
      value: BigInt(0),
      gas: BigInt(21_000),
      data: "0x"
    })).type.toBe<Promise<TransactionReceipt>>()
    expect(ethereum.devnet).type.not.toHaveProperty("injectDeposit")
  })

  it("types the raw namespaces of client.request", () => {
    const client = createDevnetClient({ chain: l1, transport })

    expect(client.request({ method: "ots_getContractCreator", params: [holder] })).type.toBe<
      Promise<{ hash: `0x${string}`; creator: Address } | null>
    >()
    expect(client.request).type.not.toBeCallableWith({ method: "ots_getContractCreator", params: [1] })
  })
})
