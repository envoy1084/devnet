import { assert, describe, it } from "@effect/vitest"
import { getContractAddress } from "viem"
import {
  entryPoint06Address,
  entryPoint07Address,
  entryPoint08Address,
  entryPoint09Address
} from "viem/account-abstraction"

import { entryPoint06, entryPoint07, entryPoint08, entryPoint09 } from "devnet/modules/internal/aa/data/entrypoints"
import * as kernel from "devnet/modules/internal/aa/data/kernel"
import * as safe from "devnet/modules/internal/aa/data/safe"
import * as safe7579 from "devnet/modules/internal/aa/data/safe7579"
import {
  simpleAccountFactory06,
  simpleAccountFactory07,
  simpleAccountFactory08,
  simpleAccountFactory09
} from "devnet/modules/internal/aa/data/simple"
import { simple7702Account08, simple7702Account09 } from "devnet/modules/internal/aa/data/simple7702"
import * as safeCore from "devnet/modules/internal/safe/data/deployments"

describe("aa data", () => {
  it("puts each EntryPoint at viem's address, and its SenderCreator where its constructor creates it", () => {
    const entryPoints = [entryPoint06, entryPoint07, entryPoint08, entryPoint09]

    assert.deepStrictEqual(
      entryPoints.map((entry) => entry.address.toLowerCase()),
      [entryPoint06Address, entryPoint07Address, entryPoint08Address, entryPoint09Address].map((address) =>
        address.toLowerCase()
      )
    )
    assert.deepStrictEqual(
      entryPoints.map((entry) => entry.children.senderCreator),
      entryPoints.map((entry) => getContractAddress({ from: entry.address, nonce: BigInt(1) }))
    )
  })

  it("deploys every SimpleAccount factory through the CREATE2 deployer, with its implementation as a child", () => {
    const factories = [simpleAccountFactory06, simpleAccountFactory07, simpleAccountFactory08, simpleAccountFactory09]

    assert.deepStrictEqual(factories.map((factory) => factory.factory), [
      "0x4e59b44847b379578588920ca78fbf26c0b4956c",
      "0x4e59b44847b379578588920ca78fbf26c0b4956c",
      "0x4e59b44847b379578588920ca78fbf26c0b4956c",
      "0x4e59b44847b379578588920ca78fbf26c0b4956c"
    ])
    assert.deepStrictEqual(
      factories.map((factory) => factory.children.implementation),
      factories.map((factory) => getContractAddress({ from: factory.address, nonce: BigInt(1) }))
    )
  })

  it("uses viem's Simple7702 delegate for EntryPoint v0.8", () => {
    assert.strictEqual(simple7702Account08.address, "0xe6Cae83BdE06E4c305530e199D7217f42808555B")
    assert.strictEqual(simple7702Account09.address, "0xa46cc63eBF4Bd77888AA327837d20b23A63a56B5")
  })

  // The addresses permissionless 0.5.2's account helpers use by default (KERNEL_VERSION_TO_ADDRESSES_MAP "0.3.3",
  // SAFE_VERSION_TO_ADDRESSES_MAP "1.4.1", and its Safe7579 defaults).
  it("puts Kernel 0.3.3 where permissionless looks for it", () => {
    assert.deepStrictEqual(
      [kernel.kernelEcdsaValidator031, kernel.kernel033, kernel.kernelFactory033, kernel.kernelFactoryStaker].map((
        entry
      ) => entry.address),
      [
        "0x845ADb2C711129d4f3966735eD98a9F09fC4cE57",
        "0xd6CEDDe84be40893d153Be9d467CD6aD37875b28",
        "0x2577507b78c2008Ff367261CB6285d44ba5eF2E9",
        "0xd703aaE79538628d27099B8c4f621bE4CCd142d5"
      ]
    )
  })

  it("deploys Safe 1.4.1 through the Safe singleton factory and its 4337 modules through the CREATE2 deployer", () => {
    assert.deepStrictEqual(
      [
        safeCore.safeSingleton141,
        safeCore.safeProxyFactory141,
        safeCore.safeMultiSend141,
        safeCore.safeMultiSendCallOnly141
      ].map((entry) => entry.factory),
      [
        "0x914d7Fec6aaC8cd542e72Bca78B30650d45643d7",
        "0x914d7Fec6aaC8cd542e72Bca78B30650d45643d7",
        "0x914d7Fec6aaC8cd542e72Bca78B30650d45643d7",
        "0x914d7Fec6aaC8cd542e72Bca78B30650d45643d7"
      ]
    )
    assert.strictEqual(safeCore.safeSingleton141.address, "0x41675C099F32341bf84BFc5382aF534df5C7461a")
    assert.strictEqual(safe.safe4337Module06.address, "0xa581c4A4DB7175302464fF3C06380BC3270b4037")
    assert.strictEqual(safe.safe4337Module07.address, "0x75cf11467937ce3F2f357CE24ffc3DBF8fD5c226")
    assert.strictEqual(safe.safeModuleSetup07.address, "0x2dd68b007B46fBe91B9A7c3EDa5A7a1063cB5b47")
    assert.strictEqual(safe7579.safe7579Adapter.address, "0x7579EE8307284F293B1927136486880611F20002")
    assert.strictEqual(safe7579.safe7579Launchpad.address, "0x7579011aB74c46090561ea277Ba79D510c6C00ff")
    assert.strictEqual(safe7579.erc7484Registry.address, "0x000000000069E2a187AEFFb852bF3cCdC95151B2")
  })
})
