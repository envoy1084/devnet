import { assert, describe, layer } from "@effect/vitest"
import type * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { opDeposits, opWithdrawals, relayer } from "devnet/modules/relayer"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { decodeEventLog, type Hex, pad, parseAbi, parseEther, type TransactionReceipt } from "viem"
import { waitForTransactionReceipt } from "viem/actions"
import { extractWithdrawalMessageLogs } from "viem/op-stack"

import { anvilServices } from "../anvil.test-utils.ts"
import { bridgeTokenAbi as tokenAbi, bridgeTokenBytecode as tokenBytecode } from "../fixtures/contracts/bridgeToken.ts"
import { chains, op } from "./relayer.test-utils.ts"

class WithWithdrawals extends Devnet.make("relayer-withdrawals").add(chains).enable(
  relayer({ routes: [opDeposits({ from: "l1", to: "op" }), opWithdrawals({ from: "op", to: "l1" })] })
) {}

const contracts = op.l2[901].l1Contracts
const bridgeAbi = parseAbi([
  "function bridgeETH(uint32 _minGasLimit, bytes _extraData) payable",
  "function bridgeERC20(address _localToken, address _remoteToken, uint256 _amount, uint32 _minGasLimit, bytes _extraData)",
  "event ETHBridgeFinalized(address indexed from, address indexed to, uint256 amount, bytes extraData)",
  "event RelayedMessage(bytes32 indexed msgHash)"
])
const portalAbi = parseAbi([
  "function l2Sender() view returns (address)",
  "function finalizedWithdrawals(bytes32) view returns (bool)"
])
const l2Bridge = "0x4200000000000000000000000000000000000010"

const send = (chain: Chain.Handle<string, any>, request: Record<string, unknown>) =>
  Effect.flatMap(
    chain.use((client) =>
      client.writeContract({ account: chain.accounts[0]!, chain: null, ...request }) as Promise<Hex>
    ),
    (hash) =>
      chain.use((client) =>
        waitForTransactionReceipt(client, { hash, pollingInterval: 50 }) as Promise<TransactionReceipt>
      )
  )

const eventNames = (logs: ReadonlyArray<{ readonly topics: ReadonlyArray<Hex>; readonly data: Hex }>) =>
  logs.flatMap((log) => {
    try {
      return [decodeEventLog({ abi: bridgeAbi, topics: log.topics as [Hex, ...Array<Hex>], data: log.data }).eventName]
    } catch {
      return []
    }
  })

describe("replay withdrawals", () => {
  layer(Layer.provideMerge(Devnet.layer(WithWithdrawals), anvilServices), {
    timeout: "60 seconds",
    excludeTestServices: true
  })((it) => {
    it.effect("withdraws ETH through the L2 bridge, finalized on the L1 as the portal would", () =>
      Effect.gen(function*() {
        const devnet = yield* Devnet.tag(WithWithdrawals)
        const account = devnet.l1.accounts[0]!.address
        // ETH in the lockbox first, from a deposit.
        yield* send(devnet.l1, {
          address: contracts.l1StandardBridge,
          abi: bridgeAbi,
          functionName: "bridgeETH",
          args: [200_000, "0x"],
          value: parseEther("2")
        })
        yield* devnet.relayer.flush({ route: "l1->op" })

        const before = yield* devnet.l1.use((client) => client.getBalance({ address: account }))
        const receipt = yield* send(devnet.op, {
          address: l2Bridge,
          abi: bridgeAbi,
          functionName: "bridgeETH",
          args: [200_000, "0x"],
          value: parseEther("0.25")
        })
        const [withdrawal] = extractWithdrawalMessageLogs(receipt)
        const [delivery] = yield* devnet.relayer.flush({ route: "op->l1" })

        assert.strictEqual(delivery?.message.id, withdrawal?.args.withdrawalHash)
        assert.includeMembers(eventNames(delivery?.receipt?.logs ?? []), ["RelayedMessage", "ETHBridgeFinalized"])
        assert.strictEqual(
          (yield* devnet.l1.use((client) => client.getBalance({ address: account }))) - before,
          parseEther("0.25")
        )
        const [l2Sender, finalized] = yield* devnet.l1.use((client) =>
          Promise.all([
            client.readContract({ address: contracts.portal, abi: portalAbi, functionName: "l2Sender" }),
            client.readContract({
              address: contracts.portal,
              abi: portalAbi,
              functionName: "finalizedWithdrawals",
              args: [withdrawal!.args.withdrawalHash]
            })
          ])
        )
        assert.strictEqual(l2Sender, "0x000000000000000000000000000000000000dEaD")
        assert.isTrue(finalized)
        // The portal is no longer impersonated.
        const impersonated = yield* Effect.exit(
          devnet.l1.use((client) =>
            client.sendTransaction({ account: contracts.portal, to: account, value: BigInt(0), chain: null })
          )
        )
        assert.isTrue(Exit.isFailure(impersonated))
      }))

    it.effect("bridges an ERC-20 to its OptimismMintableERC20 and back", () =>
      Effect.gen(function*() {
        const devnet = yield* Devnet.tag(WithWithdrawals)
        const account = devnet.l1.accounts[0]!.address
        const deployed = yield* Effect.flatMap(
          devnet.l1.use((client) =>
            client.deployContract({
              abi: tokenAbi,
              bytecode: tokenBytecode,
              account: devnet.l1.accounts[0]!,
              chain: null
            })
          ),
          (hash) => devnet.l1.use((client) => waitForTransactionReceipt(client, { hash, pollingInterval: 50 }))
        )
        const l1Token = deployed.contractAddress!
        yield* send(devnet.l1, { address: l1Token, abi: tokenAbi, functionName: "mint", args: [account, BigInt(1000)] })
        const created = yield* send(devnet.op, {
          address: "0x4200000000000000000000000000000000000012",
          abi: parseAbi([
            "function createOptimismMintableERC20(address _remoteToken, string _name, string _symbol) returns (address)"
          ]),
          functionName: "createOptimismMintableERC20",
          args: [l1Token, "Token", "TKN"]
        })
        const l2Token = `0x${created.logs.at(-1)!.topics[1]!.slice(26)}` as Hex

        yield* send(devnet.l1, {
          address: l1Token,
          abi: tokenAbi,
          functionName: "approve",
          args: [contracts.l1StandardBridge, BigInt(400)]
        })
        yield* send(devnet.l1, {
          address: contracts.l1StandardBridge,
          abi: bridgeAbi,
          functionName: "bridgeERC20",
          args: [l1Token, l2Token, BigInt(400), 200_000, "0x"]
        })
        yield* devnet.relayer.flush({ route: "l1->op" })
        const l2Balance = yield* devnet.op.use((client) =>
          client.readContract({ address: l2Token, abi: tokenAbi, functionName: "balanceOf", args: [account] })
        )
        assert.strictEqual(l2Balance, BigInt(400))

        yield* send(devnet.op, {
          address: l2Bridge,
          abi: bridgeAbi,
          functionName: "bridgeERC20",
          args: [l2Token, l1Token, BigInt(150), 200_000, "0x"]
        })
        yield* devnet.relayer.flush({ route: "op->l1" })
        const l1Balance = yield* devnet.l1.use((client) =>
          client.readContract({ address: l1Token, abi: tokenAbi, functionName: "balanceOf", args: [account] })
        )
        assert.strictEqual(l1Balance, BigInt(1000 - 400 + 150))
      }))

    it.effect("reports a withdrawal whose target reverts, with the decoded revert", () =>
      Effect.gen(function*() {
        const devnet = yield* Devnet.tag(WithWithdrawals)
        // Reverts with the 4-byte error 0xdeadbeef.
        const reverter = "0x00000000000000000000000000000000000dead1"
        yield* devnet.l1.use((client) =>
          client.setCode({ address: reverter, bytecode: "0x63deadbeef60e01b5f5260045ffd" })
        )
        yield* send(devnet.op, {
          address: "0x4200000000000000000000000000000000000016",
          abi: parseAbi(["function initiateWithdrawal(address _target, uint256 _gasLimit, bytes _data) payable"]),
          functionName: "initiateWithdrawal",
          args: [reverter, BigInt(100_000), "0x"]
        })
        const exit = yield* Effect.exit(devnet.relayer.flush({ route: "op->l1" }))
        assert.isTrue(Exit.isFailure(exit))
        const failure = Exit.isFailure(exit) ? exit.cause.reasons.find((reason) => reason._tag === "Fail") : undefined
        const reason = (failure as { readonly error: { readonly reason: Record<string, any> } } | undefined)?.error
          .reason
        assert.strictEqual(reason?._tag, "RelayFailed")
        assert.strictEqual(reason?.phase, "deliver")
        assert.strictEqual(reason?.revert?.selector, "0xdeadbeef")
        // The portal's l2Sender is reset even though the call failed.
        assert.strictEqual(
          yield* devnet.l1.use((client) => client.getStorageAt({ address: contracts.portal, slot: pad("0x32") })),
          pad("0x000000000000000000000000000000000000dead")
        )
      }))
  })
})
