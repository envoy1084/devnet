import { assert, describe, layer } from "@effect/vitest"
import * as Backend from "devnet/effect/Backend"
import * as Chain from "devnet/effect/Chain"
import * as Container from "devnet/effect/Container"
import * as Devnet from "devnet/effect/Devnet"
import { arbitrumMessaging, relayer } from "devnet/modules/relayer"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { encodeFunctionData, type Hex, keccak256, parseAbi, parseEther, toHex, type TransactionReceipt } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { waitForTransactionReceipt } from "viem/actions"

import { outboxReceiverAbi, outboxReceiverBytecode } from "../fixtures/contracts/outboxReceiver.ts"
import { liveServices } from "../processes.test-utils.ts"
import { dockerServices } from "./docker.test-utils.ts"

class WithArbitrum extends Devnet.make("relayer-arbitrum")
  .add({ l1: Chain.ethereum(), arb: Chain.custom({ backend: Container.nitroDevnode() }) })
  .enable(relayer({ routes: [arbitrumMessaging({ l1: "l1", l2: "arb" })] }))
{}

const services = Container.layerBackend.pipe(
  Layer.provide(Backend.layerProcess),
  Layer.provideMerge(Layer.merge(dockerServices, liveServices))
)

const bridge = "0x00000000000000000000000000000000000a4b17"
const bridgeAbi = parseAbi([
  "function depositEth() payable returns (uint256)",
  "function createRetryableTicket(address to, uint256 l2CallValue, uint256 maxSubmissionCost, address excessFeeRefundAddress, address callValueRefundAddress, uint256 gasLimit, uint256 maxFeePerGas, bytes data) payable returns (uint256)"
])
// The relayer's key: keccak256("devnet/relayer").
const relayerAddress = privateKeyToAccount(keccak256(toHex("devnet/relayer"))).address

const mined = (chain: Chain.Handle<string, any>, send: (client: any) => Promise<Hex>) =>
  Effect.flatMap(
    chain.use(send) as Effect.Effect<Hex, unknown>,
    (hash) =>
      chain.use((client) => waitForTransactionReceipt(client, { hash, pollingInterval: 100 })) as Effect.Effect<
        TransactionReceipt,
        unknown
      >
  )

describe("arbitrum messaging", () => {
  layer(Layer.provideMerge(Devnet.layer(WithArbitrum), services), {
    timeout: "180 seconds",
    excludeTestServices: true
  })(
    (it) => {
      it.effect("relays a deposit, a retryable from the relayer's key, and an L2-to-L1 message with its sender", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithArbitrum)
          const { arb, l1 } = devnet
          const depositor = l1.accounts[1]!

          // Deposit: the depositor's address is credited on the L2.
          const before = yield* arb.use((client) => client.getBalance({ address: depositor.address }))
          yield* mined(l1, (client) =>
            client.writeContract({
              account: depositor,
              address: bridge,
              abi: bridgeAbi,
              functionName: "depositEth",
              value: parseEther("2"),
              chain: null
            }))
          const [deposit] = yield* devnet.relayer.flush({ route: "l1->arb" })
          assert.strictEqual(deposit?.receipt?.status, "success")
          assert.strictEqual(
            (yield* arb.use((client) => client.getBalance({ address: depositor.address }))) - before,
            parseEther("2")
          )

          // Retryable: the L2 call is made by the relayer's key (a documented limit).
          const target = "0x00000000000000000000000000000000000a4b42"
          yield* mined(l1, (client) =>
            client.writeContract({
              account: depositor,
              address: bridge,
              abi: bridgeAbi,
              functionName: "createRetryableTicket",
              args: [
                target,
                BigInt(7),
                BigInt(0),
                depositor.address,
                depositor.address,
                BigInt(100_000),
                BigInt(0),
                "0x"
              ],
              value: BigInt(7),
              chain: null
            }))
          const [retryable] = yield* devnet.relayer.flush({ route: "l1->arb" })
          assert.strictEqual(retryable?.receipt?.from.toLowerCase(), relayerAddress.toLowerCase())
          assert.strictEqual(yield* arb.use((client) => client.getBalance({ address: target })), BigInt(7))

          // L2 to L1: the receiver sees the L2 sender through l2ToL1Sender().
          const deployed = yield* mined(l1, (client) =>
            client.deployContract({
              abi: outboxReceiverAbi,
              bytecode: outboxReceiverBytecode,
              account: l1.accounts[0]!,
              chain: null
            }))
          const receiver = deployed.contractAddress!
          const sender = arb.accounts[0]!
          yield* mined(arb, (client) =>
            client.writeContract({
              account: sender,
              address: "0x0000000000000000000000000000000000000064",
              abi: parseAbi(["function sendTxToL1(address destination, bytes data) payable returns (uint256)"]),
              functionName: "sendTxToL1",
              args: [receiver, encodeFunctionData({ abi: outboxReceiverAbi, functionName: "receiveMessage" })],
              value: parseEther("0.5"),
              chain: null
            }))
          const [withdrawal] = yield* devnet.relayer.flush({ route: "arb->l1" })
          assert.strictEqual(withdrawal?.receipt?.status, "success")
          const [l2Sender, received] = yield* l1.use((client) =>
            Promise.all([
              client.readContract({ address: receiver, abi: outboxReceiverAbi, functionName: "lastL2Sender" }),
              client.readContract({ address: receiver, abi: outboxReceiverAbi, functionName: "received" })
            ])
          )
          assert.strictEqual(l2Sender.toLowerCase(), sender.address.toLowerCase())
          assert.strictEqual(received, parseEther("0.5"))
        }))
    }
  )
})
