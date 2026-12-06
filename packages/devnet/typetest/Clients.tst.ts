import { describe, expect, it } from "tstyche"
import { type Chain, createTestClient, erc20Abi, publicActions, walletActions } from "viem"
import type { base, mainnet, tempoLocalnet } from "viem/chains"
import type { PublicActionsL2 } from "viem/op-stack"
import { publicActionsL1, publicActionsL2, walletActionsL1, walletActionsL2 } from "viem/op-stack"
import { tempoActions } from "viem/tempo"

import { celo, ethereum, monad, opStack } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"
import type { ClientOf, DevnetHandle, EffectChain } from "devnet/effect/internal/surface"
import type { ClientFor, DevnetTransport } from "devnet/viem/internal/clientFor"

import type { config } from "./fixtures/realistic.ts"

declare const transport: DevnetTransport

const ethereumClient = <const chain extends Chain>(chain: chain) =>
  createTestClient({ mode: "anvil", chain, transport, cacheTime: 0, pollingInterval: 50 })
    .extend(publicActions)
    .extend(walletActions)

const opL2Client = <const chain extends Chain>(chain: chain) =>
  ethereumClient(chain).extend(publicActionsL2()).extend(walletActionsL2())

const opParentClient = <const chain extends Chain>(chain: chain) =>
  ethereumClient(chain).extend(publicActionsL1()).extend(walletActionsL1())

const tempoClient = <const chain extends Chain>(chain: chain) => ethereumClient(chain).extend(tempoActions())

type EthereumClient<chain extends Chain> = ReturnType<typeof ethereumClient<chain>>
type OpL2Client<chain extends Chain> = ReturnType<typeof opL2Client<chain>>
type OpParentClient<chain extends Chain> = ReturnType<typeof opParentClient<chain>>
type TempoClient<chain extends Chain> = ReturnType<typeof tempoClient<chain>>

type Handle = DevnetHandle<typeof config>
declare const handle: Handle

const others = defineDevnet({ chains: { c: celo(), m: monad(), x: ethereum(), o: opStack({ chainId: 10 }) } })
type Others = typeof others

type OpChain = Omit<typeof base, "id"> & { readonly id: 8453 }
type L1Chain = Omit<typeof mainnet, "id"> & { readonly id: number }
type TempoChain = Omit<typeof tempoLocalnet, "id"> & { readonly id: number }

describe("family client types", () => {
  it("ethereum clients are anvil test clients with public and wallet actions", () => {
    expect(handle.l1.client.mode).type.toBe<"anvil">()
    expect(
      handle.l1.client.readContract({
        address: "0x0000000000000000000000000000000000000001",
        abi: erc20Abi,
        functionName: "balanceOf",
        args: ["0x0000000000000000000000000000000000000002"]
      })
    ).type.toBe<Promise<bigint>>()
    expect(handle.l1.client.readContract).type.not.toBeCallableWith({
      address: "0x0000000000000000000000000000000000000001",
      abi: erc20Abi,
      functionName: "nope"
    })
    expect(handle.l1.client.mine).type.toBeCallableWith({ blocks: 1 })
    expect(handle.l1.client.devnet.dealErc20).type.toBeCallableWith({
      token: "0x0000000000000000000000000000000000000001",
      to: "0x0000000000000000000000000000000000000002",
      amount: 1n
    })
  })

  it("OP-family clients carry the L2 actions with the chain generic kept", () => {
    expect(handle.app.client).type.toHaveProperty("estimateL1Gas")
    expect(handle.op.client).type.toHaveProperty("estimateL1Gas")
    expect<ClientOf<typeof config, "app">>().type.toBeAssignableTo<PublicActionsL2<OpChain, undefined>>()
    expect<ReturnType<ReturnType<typeof publicActionsL2>>>().type.not.toBe<PublicActionsL2<OpChain, undefined>>()
  })

  it("a chain that parents an OP chain carries L1 actions; others do not", () => {
    expect(handle.l1.client).type.toHaveProperty("getWithdrawalStatus")
    expect(handle.app.client).type.not.toHaveProperty("getWithdrawalStatus")
    expect(handle.op.client).type.not.toHaveProperty("getWithdrawalStatus")
  })

  it("tempo clients carry the tempo actions", () => {
    expect(handle.t.client).type.toHaveProperty("faucet")
    expect(handle.t.client).type.toHaveProperty("dex")
    expect(handle.l1.client).type.not.toHaveProperty("faucet")
  })

  it("celo, monad and plain ethereum chains have the ethereum shape", () => {
    expect<ClientOf<Others, "c">>().type.not.toHaveProperty("estimateL1Gas")
    expect<ClientOf<Others, "m">>().type.not.toHaveProperty("faucet")
    expect<ClientOf<Others, "x">>().type.not.toHaveProperty("getWithdrawalStatus")
    expect<ClientOf<Others, "o">>().type.toHaveProperty("estimateL1Gas")
  })

  it("chain id literals survive", () => {
    expect(handle.app.chain.id).type.toBe<8453>()
    expect(handle.op.chainId).type.toBe<901>()
    expect(handle.l1.chain.id).type.toBe<number>()
  })

  it("the table is satisfied by viem's own composition for each family", () => {
    expect<EthereumClient<L1Chain>>().type.toBeAssignableTo<Omit<ClientFor<"ethereum", false, L1Chain>, "devnet">>()
    expect<OpL2Client<OpChain>>().type.toBeAssignableTo<Omit<ClientFor<"base", false, OpChain>, "devnet">>()
    expect<OpParentClient<L1Chain>>().type.toBeAssignableTo<Omit<ClientFor<"ethereum", true, L1Chain>, "devnet">>()
    expect<TempoClient<TempoChain>>().type.toBeAssignableTo<Omit<ClientFor<"tempo", false, TempoChain>, "devnet">>()
  })

  it("the client is identical on the Promise handle and the Effect service", () => {
    expect<Handle["app"]["client"]>().type.toBe<EffectChain<typeof config, "app">["client"]>()
    expect<Handle["l1"]["client"]>().type.toBe<EffectChain<typeof config, "l1">["client"]>()
  })
})
