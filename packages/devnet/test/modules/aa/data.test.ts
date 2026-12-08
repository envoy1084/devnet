import { assert, describe, it } from "@effect/vitest"
import { getContractAddress } from "viem"
import {
  entryPoint06Address,
  entryPoint07Address,
  entryPoint08Address,
  entryPoint09Address
} from "viem/account-abstraction"

import { entryPoint06, entryPoint07, entryPoint08, entryPoint09 } from "devnet/modules/internal/aa/data/entrypoints"
import {
  simpleAccountFactory06,
  simpleAccountFactory07,
  simpleAccountFactory08,
  simpleAccountFactory09
} from "devnet/modules/internal/aa/data/simple"
import { simple7702Account08, simple7702Account09 } from "devnet/modules/internal/aa/data/simple7702"
import {
  entryPointSimulations07,
  entryPointSimulations08,
  entryPointSimulations09
} from "devnet/modules/internal/aa/data/simulations"

describe("aa data", () => {
  it("puts each EntryPoint at viem's address, and its SenderCreator where its constructor creates it", () => {
    for (
      const [entry, address] of [
        [entryPoint06, entryPoint06Address],
        [entryPoint07, entryPoint07Address],
        [entryPoint08, entryPoint08Address],
        [entryPoint09, entryPoint09Address]
      ] as const
    ) {
      assert.strictEqual(entry.address.toLowerCase(), address.toLowerCase())
      assert.strictEqual(entry.children.senderCreator, getContractAddress({ from: entry.address, nonce: BigInt(1) }))
    }
  })

  it("deploys every SimpleAccount factory through the CREATE2 deployer, with its implementation as a child", () => {
    for (
      const factory of [simpleAccountFactory06, simpleAccountFactory07, simpleAccountFactory08, simpleAccountFactory09]
    ) {
      assert.strictEqual(factory.factory, "0x4e59b44847b379578588920ca78fbf26c0b4956c")
      assert.strictEqual(
        factory.children.implementation,
        getContractAddress({ from: factory.address, nonce: BigInt(1) })
      )
    }
  })

  it("uses viem's Simple7702 delegate for EntryPoint v0.8", () => {
    assert.strictEqual(simple7702Account08.address, "0xe6Cae83BdE06E4c305530e199D7217f42808555B")
    assert.strictEqual(simple7702Account09.address, "0xa46cc63eBF4Bd77888AA327837d20b23A63a56B5")
  })

  it("keeps the simulation contracts' creation code with their ABI", () => {
    for (const simulations of [entryPointSimulations07, entryPointSimulations08, entryPointSimulations09]) {
      assert.isTrue(simulations.abi.some((item) => item.type === "function" && item.name === "simulateHandleOp"))
      assert.isAbove(simulations.bytecode.length, 2)
    }
  })
})
