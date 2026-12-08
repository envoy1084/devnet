import { assert, describe, layer } from "@effect/vitest"
import type * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { relayer, superchainInterop } from "devnet/modules/relayer"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import {
  encodeAbiParameters,
  encodeFunctionData,
  type Hex,
  keccak256,
  parseAbi,
  type TransactionReceipt,
  zeroHash
} from "viem"
import { waitForTransactionReceipt } from "viem/actions"

import { anvilServices } from "../anvil.test-utils.ts"
import { dependentAbi, dependentBytecode } from "../fixtures/contracts/dependent.ts"
import { chains } from "./relayer.test-utils.ts"

class WithInterop extends Devnet.make("relayer-interop").add(chains).enable(
  relayer({ routes: [superchainInterop({ chains: ["op", "op2"], validate: "strict" })] })
) {}

const messenger = "0x4200000000000000000000000000000000000023"
const inbox = "0x4200000000000000000000000000000000000022"
const messengerAbi = parseAbi([
  "struct Identifier { address origin; uint256 blockNumber; uint256 logIndex; uint256 timestamp; uint256 chainId; }",
  "function sendMessage(uint256 _destination, address _target, bytes _message) returns (bytes32)",
  "function relayMessage(Identifier _id, bytes _sentMessage) payable returns (bytes)",
  "function messageNonce() view returns (uint256)"
])
const inboxAbi = parseAbi([
  "struct Identifier { address origin; uint256 blockNumber; uint256 logIndex; uint256 timestamp; uint256 chainId; }",
  "function calculateChecksum(Identifier _id, bytes32 _msgHash) pure returns (bytes32)"
])

type AnyChain = Chain.Handle<string, any>

const mined = (chain: AnyChain, send: (client: any) => Promise<Hex>) =>
  Effect.flatMap(
    chain.use(send) as Effect.Effect<Hex, unknown>,
    (hash) =>
      chain.use((client) => waitForTransactionReceipt(client, { hash, pollingInterval: 50 })) as Effect.Effect<
        TransactionReceipt,
        unknown
      >
  )

const deployDependent = (chain: AnyChain) =>
  Effect.map(
    mined(chain, (client) =>
      client.deployContract({
        abi: dependentAbi,
        bytecode: dependentBytecode,
        account: chain.accounts[0]!,
        chain: null
      })),
    (receipt) => receipt.contractAddress!
  )

const send = (chain: AnyChain, destination: number, target: Hex, dependency: Hex) =>
  mined(chain, (client) =>
    client.writeContract({
      account: chain.accounts[0]!,
      address: messenger,
      abi: messengerAbi,
      functionName: "sendMessage",
      args: [
        BigInt(destination),
        target,
        encodeFunctionData({ abi: dependentAbi, functionName: "act", args: [dependency] })
      ],
      chain: null
    }))

const calls = (chain: AnyChain, target: Hex) =>
  chain.use((client) =>
    client.readContract({ address: target, abi: dependentAbi, functionName: "calls" })
  ) as Effect.Effect<
    bigint,
    unknown
  >

interface Identifier {
  readonly origin: Hex
  readonly blockNumber: bigint
  readonly logIndex: bigint
  readonly timestamp: bigint
  readonly chainId: bigint
}

// A user relaying a message with the right access list, outside the relayer.
const relayByHand = (chain: AnyChain, identifier: Identifier, payload: Hex) =>
  Effect.flatMap(
    chain.use((client) =>
      client.readContract({
        address: inbox,
        abi: inboxAbi,
        functionName: "calculateChecksum",
        args: [identifier, keccak256(payload)]
      })
    ) as Effect.Effect<Hex, unknown>,
    (checksum) =>
      mined(chain, (client) =>
        client.writeContract({
          account: chain.accounts[0]!,
          address: messenger,
          abi: messengerAbi,
          functionName: "relayMessage",
          args: [identifier, payload],
          accessList: [{ address: inbox, storageKeys: [checksum] }],
          gas: BigInt(1_000_000),
          chain: null
        }))
  )

const reasonOf = <A, E>(exit: Exit.Exit<A, E>) => {
  if (Exit.isSuccess(exit)) return undefined
  const failure = exit.cause.reasons.find((reason) => reason._tag === "Fail") as
    | { readonly error: { readonly reason?: Record<string, any>; readonly message?: string } }
    | undefined
  return failure?.error
}

describe("superchain interop", () => {
  layer(Layer.provideMerge(Devnet.layer(WithInterop), anvilServices), {
    timeout: "60 seconds",
    excludeTestServices: true
  })(
    (it) => {
      it.effect("relays a message once, and a replay by hand fails on chain", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithInterop)
          const target = yield* deployDependent(devnet.op2)
          yield* send(devnet.op, 902, target, zeroHash)
          const [delivery, ...rest] = yield* devnet.relayer.flush()
          assert.lengthOf(rest, 0)
          assert.strictEqual(delivery?.message.route, "op->op2")
          assert.strictEqual(yield* calls(devnet.op2, target), BigInt(1))

          const payload = delivery!.message.payload as { readonly identifier: Identifier; readonly payload: Hex }
          // Sent without a simulation (explicit gas), the replay is mined and reverts (MessageAlreadyRelayed).
          const replay = yield* relayByHand(devnet.op2, payload.identifier, payload.payload)
          assert.strictEqual(replay.status, "reverted")
          assert.lengthOf(yield* devnet.relayer.flush(), 0)
          assert.strictEqual(yield* calls(devnet.op2, target), BigInt(1))
        }))

      it.effect("refuses a forged identifier under strict validation", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithInterop)
          const target = yield* deployDependent(devnet.op2)
          yield* send(devnet.op, 902, target, zeroHash)
          const [message] = yield* devnet.relayer.scan()
          const payload = message!.payload as { readonly identifier: Identifier; readonly payload: Hex }
          const forged = { ...payload.identifier, chainId: BigInt(903) }
          const error = reasonOf(yield* Effect.exit(relayByHand(devnet.op2, forged, payload.payload)))
          assert.strictEqual(error?.reason?._tag, "InvalidMessage")
          assert.strictEqual(error?.reason?.check, "not-in-dependency-set")
          assert.strictEqual(yield* calls(devnet.op2, target), BigInt(0))
          yield* devnet.relayer.flush()
        }))

      it.effect("parks a message until the message it needs is relayed, in the same flush", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithInterop)
          const target = yield* deployDependent(devnet.op2)
          const sender = devnet.op.accounts[0]!.address
          const nonce = (yield* devnet.op.use((client) =>
            client.readContract({ address: messenger, abi: messengerAbi, functionName: "messageNonce" })
          )) as bigint
          // The first message needs the second one, sent right after it with the next nonce.
          const needed = keccak256(encodeAbiParameters(
            [{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "address" }, { type: "address" }, {
              type: "bytes"
            }],
            [
              BigInt(902),
              BigInt(901),
              nonce + BigInt(1),
              sender,
              target,
              encodeFunctionData({ abi: dependentAbi, functionName: "act", args: [zeroHash] })
            ]
          ))
          yield* send(devnet.op, 902, target, needed)
          yield* send(devnet.op, 902, target, zeroHash)
          const deliveries = yield* devnet.relayer.flush()
          assert.lengthOf(deliveries, 2)
          assert.strictEqual(deliveries[0]!.message.id, needed)
          assert.strictEqual(yield* calls(devnet.op2, target), BigInt(2))
        }))
    }
  )
})
