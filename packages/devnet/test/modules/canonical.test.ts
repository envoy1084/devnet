import { assert, describe, it, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import {
  encodeAbiParameters,
  encodeFunctionData,
  getContractAddress,
  type Hex,
  keccak256,
  parseEther,
  serializeErc6492Signature,
  toHex
} from "viem"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import type * as DevnetError from "devnet/effect/DevnetError"
import * as SetupModule from "devnet/effect/SetupModule"
import { canonical, opStackWeth } from "devnet/modules/canonical"
import {
  create2Deployer,
  multicall3,
  permit2,
  safeSingletonFactory,
  universalSigValidator,
  weth
} from "devnet/modules/internal/canonical/bytecode"
import * as safeData from "devnet/modules/internal/canonical/data/safe"

import { anvilServices } from "../anvil.test-utils.ts"
import { ownedWalletFactoryAbi, ownedWalletFactoryBytecode } from "../fixtures/contracts/ownedWallet.ts"

class Local extends Devnet.make("canonical").add({
  l1: Chain.ethereum(),
  op: Chain.opStack({ parent: "l1", chainId: 901 }),
  bare: Chain.ethereum({ anvil: { evm: { disableCreate2Deployer: true } } })
}).enable(
  canonical({ chains: ["l1", "op", "bare"] }),
  canonical({ chains: ["l1"], include: ["create2Deployer", "safeSingletonFactory"] }).as("again")
) {}

const codeHash = (chain: Chain.Handle, address: Hex) =>
  Effect.map(
    chain.use((client) => client.getCode({ address })),
    (code) => (code === undefined ? undefined : keccak256(code))
  )

// Permit2's EIP-712 domain: name "Permit2", the chain id, the contract.
const permit2Domain = (chainId: number) =>
  keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "address" }],
    [
      keccak256(toHex("EIP712Domain(string name,uint256 chainId,address verifyingContract)")),
      keccak256(toHex("Permit2")),
      BigInt(chainId),
      permit2.address
    ]
  ))

describe("canonical", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("installs every singleton with its recorded code", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const bare = yield* Devnet.chain(Local, "bare")

          assert.deepStrictEqual(l1.canonical.installed, {
            create2Deployer: "existing",
            multicall3: "installed",
            permit2: "installed",
            safeSingletonFactory: "installed",
            universalSigValidator: "installed",
            weth: "installed"
          })
          assert.strictEqual(bare.canonical.installed.create2Deployer, "installed")
          assert.deepStrictEqual(
            yield* Effect.forEach(
              [
                create2Deployer.address,
                multicall3.address,
                permit2.address,
                safeSingletonFactory.address,
                universalSigValidator.address,
                l1.canonical.weth.address
              ],
              (address) => codeHash(bare, address)
            ),
            [
              create2Deployer.codeHash,
              multicall3.codeHash,
              permit2.codeHash,
              safeSingletonFactory.codeHash,
              universalSigValidator.codeHash,
              weth.codeHash
            ]
          )
        }))

      it.effect("installs without mining a block", () =>
        Effect.gen(function*() {
          const bare = yield* Devnet.chain(Local, "bare")
          assert.strictEqual(yield* bare.use((client) => client.getBlockNumber()), BigInt(0))
        }))

      it.effect("finds the singletons already there the second time", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          // Contracts with labels cannot be exported twice on a chain, so the second instance takes the factories.
          assert.deepStrictEqual(l1.again.installed, { create2Deployer: "existing", safeSingletonFactory: "existing" })
        }))

      it.effect("serves Multicall3 and Permit2 for this chain", () =>
        Effect.gen(function*() {
          const op = yield* Devnet.chain(Local, "op")

          const [chainId, domain, blockNumber] = yield* op.use((client) =>
            Promise.all([
              op.canonical.multicall3.read.getChainId(),
              op.canonical.permit2.read.DOMAIN_SEPARATOR(),
              client.multicall({
                contracts: [{
                  address: multicall3.address,
                  abi: op.canonical.multicall3.abi,
                  functionName: "getBlockNumber"
                }],
                allowFailure: false
              })
            ])
          )
          assert.strictEqual(chainId, BigInt(901))
          assert.strictEqual(domain, permit2Domain(901))
          assert.deepStrictEqual(blockNumber, [yield* op.use((client) => client.getBlockNumber())])
        }))

      it.effect("reads Permit2's allowances and nonces, and decodes its signature-transfer reverts", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const permit2 = l1.canonical.permit2
          const owner = l1.accounts[1]!.address
          const spender = l1.accounts[2]!
          const permitted = { token: l1.canonical.weth.address, amount: BigInt(1) }
          const deadline = BigInt(2) ** BigInt(48)

          const [allowance, bitmap] = yield* l1.use(() =>
            Promise.all([
              permit2.read.allowance([owner, permitted.token, spender.address]),
              permit2.read.nonceBitmap([owner, BigInt(0)])
            ])
          )
          const witness = yield* Effect.flip(l1.use(() =>
            permit2.simulate.permitWitnessTransferFrom([
              { permitted, nonce: BigInt(0), deadline },
              { to: spender.address, requestedAmount: BigInt(1) },
              owner,
              keccak256(toHex("witness")),
              "Witness witness)Witness(uint256 value)TokenPermissions(address token,uint256 amount)",
              "0x1234"
            ], { account: spender })
          ))
          const batch = yield* Effect.flip(l1.use(() =>
            permit2.simulate.permitTransferFrom([
              { permitted: [permitted], nonce: BigInt(0), deadline },
              [],
              owner,
              "0x1234"
            ], { account: spender })
          ))

          assert.deepStrictEqual(allowance, [BigInt(0), 0, 0])
          assert.strictEqual(bitmap, BigInt(0))
          assert.deepInclude(witness.reason, { _tag: "ContractReverted", errorName: "InvalidSignatureLength" })
          assert.deepInclude(batch.reason, { _tag: "ContractReverted", errorName: "LengthMismatch" })
        }))

      it.effect("puts WETH at the OP Stack predeploy, and wraps and unwraps ether", () =>
        Effect.scoped(Effect.gen(function*() {
          const op = yield* Devnet.chain(Local, "op")
          yield* Effect.acquireRelease(Effect.orDie(op.snapshot), (snapshot) => Effect.orDie(op.revert(snapshot)))
          const holder = op.accounts[3]!

          yield* op.send({ account: holder, to: opStackWeth, value: parseEther("2") })
          yield* op.send({
            account: holder,
            to: opStackWeth,
            data: encodeFunctionData({ abi: weth.abi, functionName: "withdraw", args: [parseEther("0.5")] })
          })

          assert.strictEqual(op.canonical.weth.address, opStackWeth)
          assert.strictEqual(yield* op.use(() => op.canonical.weth.read.balanceOf([holder.address])), parseEther("1.5"))
        })))

      it.effect("deploys through the Safe singleton factory at the predicted address", () =>
        Effect.scoped(Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
          const salt = keccak256(toHex("safe"))
          const initCode = "0x600a600c600039600a6000f3602a60005260206000f3" as const

          yield* l1.send({ to: l1.canonical.safeSingletonFactory, data: `${salt}${initCode.slice(2)}` })
          const address = getContractAddress({
            opcode: "CREATE2",
            from: safeSingletonFactory.address,
            salt,
            bytecode: initCode
          })

          assert.isDefined(yield* l1.use((client) => client.getCode({ address })))
        })))

      it.effect("lists the singletons with an ABI as labelled contracts", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          assert.deepStrictEqual(Object.keys(l1.contracts).sort(), [
            "multicall3",
            "permit2",
            "universalSigValidator",
            "weth"
          ])
        }))

      it.effect("validates an ERC-6492 signature of an account not deployed yet", () =>
        Effect.scoped(Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
          const [owner, stranger] = [l1.accounts[1]!, l1.accounts[2]!]
          const factory = yield* l1.deploy({
            artifact: { abi: ownedWalletFactoryAbi, bytecode: ownedWalletFactoryBytecode },
            label: "OwnedWalletFactory"
          })
          const salt = keccak256(toHex("wallet"))
          const wallet = yield* l1.use(() => factory.contract.read.predict([owner.address, salt]))
          const hash = keccak256(toHex("hello"))
          // The ERC-6492 wrapper: the factory call that deploys the wallet, then the owner's ERC-1271 signature.
          const wrapped = (signer: typeof owner) =>
            Effect.map(l1.use(() => signer.sign({ hash })), (signature) =>
              serializeErc6492Signature({
                address: factory.address,
                data: encodeFunctionData({
                  abi: ownedWalletFactoryAbi,
                  functionName: "deploy",
                  args: [owner.address, salt]
                }),
                signature
              }))
          const [valid, forged] = [yield* wrapped(owner), yield* wrapped(stranger)]

          const [byValidator, byViem, byStranger] = yield* l1.use((client) =>
            Promise.all([
              l1.canonical.universalSigValidator.simulate.isValidSig([wallet, hash, valid]).then(({ result }) =>
                result
              ),
              // viem verifies through the chain's `erc6492Verifier`, which canonical points at the singleton.
              client.verifyHash({ address: wallet, hash, signature: valid }),
              client.verifyHash({ address: wallet, hash, signature: forged })
            ])
          )

          assert.deepStrictEqual([byValidator, byViem, byStranger], [true, true, false])
          assert.strictEqual(
            (l1.client.chain as { readonly contracts?: Record<string, { readonly address: string }> }).contracts
              ?.erc6492Verifier?.address,
            universalSigValidator.address
          )
          assert.isUndefined(yield* l1.use((client) => client.getCode({ address: wallet })))
        })))
    }
  )

  describe("safe", () => {
    // Neither deployer factory on the chain, and no other singleton: Safe needs nothing else.
    class Safes extends Devnet.make("canonical-safe").add({
      l1: Chain.ethereum({ anvil: { evm: { disableCreate2Deployer: true } } })
    }).enable(canonical({ chains: ["l1"], include: [], safe: ["1.3.0", "1.4.1"] })) {}

    layer(Layer.provideMerge(Devnet.layer(Safes), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
      (it) => {
        it.effect("deploys both Safe versions with the code mainnet has at their addresses", () =>
          Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Safes, "l1")
            const entries = Object.values(safeData)

            const hashes = yield* Effect.forEach(entries, (entry) => codeHash(l1, entry.address as Hex))

            assert.strictEqual(entries.length, 16)
            assert.deepStrictEqual(hashes, entries.map((entry) => entry.codeHash))
            assert.strictEqual(
              l1.canonical.safe["1.3.0"].singleton.address,
              "0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552"
            )
            assert.strictEqual(
              l1.canonical.safe["1.4.1"].l2Singleton.address,
              "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762"
            )
          }))

        it.effect("runs the singletons' constructors, which lock them with a threshold of 1", () =>
          Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Safes, "l1")
            const { safe } = l1.canonical

            const read = yield* l1.use(() =>
              Promise.all([
                safe["1.3.0"].singleton.read.VERSION(),
                safe["1.3.0"].singleton.read.getThreshold(),
                safe["1.4.1"].singleton.read.VERSION(),
                safe["1.4.1"].l2Singleton.read.getThreshold()
              ])
            )

            assert.deepStrictEqual(read, ["1.3.0", BigInt(1), "1.4.1", BigInt(1)])
          }))
      }
    )
  })

  describe("existing code", () => {
    // Junk at Multicall3's address before canonical runs, as on a chain where something else lives there.
    const squatter = SetupModule.make({
      name: "squatter",
      chains: ["l1"],
      setup: (ctx) =>
        Effect.map(
          ctx.etch({ label: "squatter", abi: [], address: multicall3.address, code: "0x6001600155" }),
          () => ({})
        )
    })
    const build = <D extends Devnet.Devnet.Any>(devnet: D) =>
      Effect.scoped(Layer.build(Devnet.layer(devnet) as Layer.Layer<unknown, DevnetError.DevnetError>)).pipe(
        Effect.provide(anvilServices)
      )

    it.live("fails on other code at a singleton's address, or keeps it with onExisting: keep", () =>
      Effect.gen(function*() {
        class Verify extends Devnet.make("squat-verify").add({ l1: Chain.ethereum() }).enable(
          squatter,
          canonical({ chains: ["l1"], include: ["multicall3"] })
        ) {}
        class Keep extends Devnet.make("squat-keep").add({ l1: Chain.ethereum() }).enable(
          squatter,
          canonical({ chains: ["l1"], include: ["multicall3"], onExisting: "keep" })
        ) {}

        const error = yield* Effect.flip(build(Verify))
        yield* build(Keep)

        assert.strictEqual(error.reason._tag, "ModuleFailed")
        const cause = (error.reason as { readonly cause: DevnetError.DevnetError }).cause
        assert.strictEqual(cause.reason._tag, "CodeMismatch")
        assert.deepInclude(cause.reason, { label: "multicall3", expected: multicall3.codeHash })
      }))

    it.live("deploys Multicall3 and the CREATE2 deployer with their presigned transactions", () =>
      Effect.gen(function*() {
        class Presigned extends Devnet.make("presigned").add({
          l1: Chain.ethereum({ anvil: { evm: { disableCreate2Deployer: true } } })
        }).enable(canonical({ chains: ["l1"], include: ["create2Deployer", "multicall3"], install: "presigned" })) {}

        const hashes = yield* Effect.scoped(Effect.gen(function*() {
          const context = yield* Layer.build(Devnet.layer(Presigned))
          const l1 = yield* Effect.provideContext(Devnet.chain(Presigned, "l1"), context)
          return {
            installed: l1.canonical.installed,
            deployer: yield* codeHash(l1, create2Deployer.address),
            multicall3: yield* codeHash(l1, multicall3.address),
            blocks: yield* l1.use((client) => client.getBlockNumber())
          }
        })).pipe(Effect.provide(anvilServices))

        assert.deepStrictEqual(hashes, {
          installed: { create2Deployer: "installed", multicall3: "installed" },
          deployer: create2Deployer.codeHash,
          multicall3: multicall3.codeHash,
          blocks: BigInt(2)
        })
      }))
  })
})
