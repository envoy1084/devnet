import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"
import { superchain } from "devnet/modules/relayer"
import { describe, expect, it } from "tstyche"
import type { ChainContract } from "viem"
import { publicActionsL1 } from "viem/op-stack"

const op = superchain({ l2: [901] })
const config = defineDevnet({ chains: { l1: ethereum(op.l1), op: opStack({ parent: "l1", ...op.l2[901] }) } })

describe("OP chain contracts", () => {
  it("types the L1 contracts by the parent's id, as viem's OP Stack actions read them", async () => {
    const devnet = await createDevnet(config)
    expect(devnet.op.chain.contracts.portal[900]).type.toBe<ChainContract>()
    expect(devnet.op.chain.contracts.disputeGameFactory[900]).type.toBe<ChainContract>()
    const l1 = devnet.l1.client.extend(publicActionsL1())
    expect(l1.getWithdrawalStatus).type.toBeCallableWith({
      receipt: {} as never,
      targetChain: devnet.op.chain
    })
  })

  it("leaves chains without a parent alone", async () => {
    const devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
    expect(devnet.l1.chain).type.not.toHaveProperty("contracts.portal")
  })
})
