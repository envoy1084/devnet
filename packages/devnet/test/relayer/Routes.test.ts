import { assert, describe, layer } from "@effect/vitest"
import type * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Route from "devnet/effect/Route"
import { opDeposits, relayer, route } from "devnet/modules/relayer"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import { encodeFunctionData, type Hex, pad, parseEther, toFunctionSelector } from "viem"

import { anvilServices } from "../anvil.test-utils.ts"
import { mailboxAbi } from "../fixtures/contracts/mailbox.ts"
import { chains, deposit, dispatch, dispatchEvent, installMailbox, op } from "./relayer.test-utils.ts"

// One mailbox per route, so routes never see each other's messages.
const box = (n: number): Hex => `0x00000000000000000000000000000000000b0${n.toString().padStart(3, "0")}`
const mail = {
  l1: box(1),
  op: box(2),
  echoOp: box(3),
  echoL1: box(4),
  loop: box(5),
  impersonated: box(6),
  admin: box(7)
}
const marker = "0x000000000000000000000000000000000000beef" as const
const sender = "0x0000000000000000000000000000000000005e4d" as const
const credited = "0x000000000000000000000000000000000000c4ed" as const

interface Mail {
  readonly nonce: bigint
  readonly data: Hex
}
const decodeMail = (log: Route.WatchedLog): Mail => ({
  nonce: log.args["nonce"] as bigint,
  data: log.args["data"] as Hex
})
const deliverCall = (mailbox: Hex, message: Mail) =>
  Route.DeliveryPlan.Call({
    to: mailbox,
    data: encodeFunctionData({ abi: mailboxAbi, functionName: "deliver", args: [message.nonce, message.data] })
  })

const routes = [
  opDeposits({ from: "l1", to: "op" }),
  route({
    id: "mail",
    source: "l1",
    destination: "op",
    watch: { address: mail.l1, event: dispatchEvent },
    decode: decodeMail,
    plan: (message: Mail) => deliverCall(mail.op, message)
  }),
  // Delivered from an impersonated address, with the marker slot set for the call and cleared after it.
  route({
    id: "impersonated",
    source: "l1",
    destination: "op",
    watch: { address: mail.impersonated, event: dispatchEvent },
    decode: decodeMail,
    plan: (message: Mail) =>
      Route.DeliveryPlan.Impersonated({
        from: sender,
        to: mail.op,
        data: encodeFunctionData({
          abi: mailboxAbi,
          functionName: "deliver",
          args: [message.nonce + BigInt(100), "0x"]
        }),
        storage: {
          before: [{ address: marker, slot: pad("0x01"), value: pad("0x01") }],
          after: [{ address: marker, slot: pad("0x01"), value: pad("0x00") }]
        }
      })
  }),
  route({
    id: "admin",
    source: "l1",
    destination: "op",
    watch: { address: mail.admin, event: dispatchEvent },
    decode: decodeMail,
    plan: (message: Mail) =>
      Route.DeliveryPlan.Sequence([
        Route.DeliveryPlan.Admin({ method: "anvil_addBalance", params: [credited, "0x64"] }),
        deliverCall(mail.op, { nonce: message.nonce + BigInt(200), data: message.data })
      ])
  }),
  // Its plan always fails, and redelivers nonce 0, which reverts.
  route({
    id: "broken",
    source: "l1",
    destination: "op",
    watch: { address: box(8), event: dispatchEvent },
    decode: decodeMail,
    plan: (message: Mail) => {
      if (message.data === "0xdead") throw new Error("cannot plan this message")
      return deliverCall(mail.op, { nonce: BigInt(0), data: "0x" })
    }
  }),
  // An L2 message back to the L1, started by a deposit's L2 call.
  route({
    id: "echo",
    source: "op",
    destination: "l1",
    watch: { address: mail.echoOp, event: dispatchEvent },
    decode: decodeMail,
    plan: (message: Mail) => deliverCall(mail.echoL1, message)
  }),
  // Every delivery dispatches again: it never settles.
  route({
    id: "loop",
    source: "l1",
    destination: "l1",
    watch: { address: mail.loop, event: dispatchEvent },
    decode: decodeMail,
    plan: (message: Mail) =>
      Route.DeliveryPlan.Call({
        to: mail.loop,
        data: encodeFunctionData({ abi: mailboxAbi, functionName: "dispatch", args: [mail.loop, message.data] })
      })
  })
] as const

class WithRoutes extends Devnet.make("relayer-routes").add(chains).enable(relayer({ routes })) {}

const reasonOf = <A, E>(exit: Exit.Exit<A, E>) => {
  if (Exit.isSuccess(exit)) return undefined
  const failure = exit.cause.reasons.find((reason) => reason._tag === "Fail") as
    | { readonly error: { readonly reason: Record<string, any> } }
    | undefined
  return failure?.error.reason
}

const delivered = (chain: Chain.Handle<string, any>, mailbox: Hex, nonce: bigint) =>
  chain.use((client) =>
    client.readContract({ address: mailbox, abi: mailboxAbi, functionName: "delivered", args: [nonce] })
  )

describe("relayer routes", () => {
  layer(Layer.provideMerge(Devnet.layer(WithRoutes), anvilServices), {
    timeout: "60 seconds",
    excludeTestServices: true
  })(
    (it) => {
      it.effect("delivers a custom mailbox route with a relayer-signed call", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithRoutes)
          yield* installMailbox(devnet.l1, mail.l1)
          yield* installMailbox(devnet.op, mail.op)
          yield* dispatch(devnet.l1, mail.l1, "0x1234")
          assert.lengthOf(yield* devnet.relayer.pending(), 0)
          const deliveries = yield* devnet.relayer.flush({ route: "mail" })
          assert.lengthOf(deliveries, 1)
          assert.strictEqual(deliveries[0]!.receipt?.status, "success")
          assert.isTrue(yield* delivered(devnet.op, mail.op, BigInt(0)))
          assert.strictEqual((yield* devnet.relayer.messages({ route: "mail" }))[0]?.status, "delivered")
        }))

      it.effect("delivers from an impersonated address inside a storage bracket, gas paid by devnet", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithRoutes)
          yield* installMailbox(devnet.l1, mail.impersonated)
          yield* installMailbox(devnet.op, mail.op)
          const before = yield* devnet.op.use((client) => client.getBalance({ address: sender }))
          yield* dispatch(devnet.l1, mail.impersonated, "0x")
          yield* devnet.relayer.flush({ route: "impersonated" })
          assert.isTrue(yield* delivered(devnet.op, mail.op, BigInt(100)))
          assert.strictEqual(
            yield* devnet.op.use((client) => client.getStorageAt({ address: marker, slot: pad("0x01") })),
            pad("0x00")
          )
          assert.strictEqual(yield* devnet.op.use((client) => client.getBalance({ address: sender })), before)
        }))

      it.effect("runs an admin method and a call in sequence", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithRoutes)
          yield* installMailbox(devnet.l1, mail.admin)
          yield* installMailbox(devnet.op, mail.op)
          const before = yield* devnet.op.use((client) => client.getBalance({ address: credited }))
          yield* dispatch(devnet.l1, mail.admin, "0x")
          const [delivery] = yield* devnet.relayer.flush({ route: "admin" })
          assert.strictEqual(delivery?.receipt?.status, "success")
          assert.strictEqual(
            (yield* devnet.op.use((client) => client.getBalance({ address: credited }))) - before,
            BigInt(100)
          )
          assert.isTrue(yield* delivered(devnet.op, mail.op, BigInt(200)))
        }))

      it.effect("reports a failed plan and a reverted delivery as RelayFailed with the phase and the revert", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithRoutes)
          yield* installMailbox(devnet.l1, box(8))
          yield* installMailbox(devnet.op, mail.op)
          yield* dispatch(devnet.l1, box(8), "0xdead")
          const planned = reasonOf(yield* Effect.exit(devnet.relayer.flush({ route: "broken" })))
          assert.strictEqual(planned?._tag, "RelayFailed")
          assert.strictEqual(planned?.phase, "plan")
          assert.include(planned?.detail, "cannot plan this message")

          // nonce 0 of the op mailbox is delivered by the first test or here; the second delivery reverts.
          yield* dispatch(devnet.l1, box(8), "0x01")
          yield* dispatch(devnet.l1, box(8), "0x02")
          const reverted = reasonOf(yield* Effect.exit(devnet.relayer.flush({ route: "broken" })))
          assert.strictEqual(reverted?._tag, "RelayFailed")
          assert.strictEqual(reverted?.phase, "deliver")
          assert.strictEqual(reverted?.revert?.selector, toFunctionSelector("error AlreadyDelivered(uint256)"))
          const failed = yield* devnet.relayer.messages({ route: "broken", status: "failed" })
          assert.isAtLeast(failed.length, 1)
        }))

      it.effect("clears an unconsumed auto delivery failure on reset", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithRoutes)
          yield* devnet.reset
          yield* installMailbox(devnet.l1, box(8))
          yield* devnet.relayer.setMode("auto")
          const failed = yield* Effect.forkChild(
            devnet.relayer.waitFor({ route: "broken", status: "failed" }, { timeout: "10 seconds" }),
            { startImmediately: true }
          )
          yield* dispatch(devnet.l1, box(8), "0xdead")
          yield* Fiber.join(failed)

          yield* devnet.reset
          assert.deepStrictEqual(yield* devnet.relayer.flush(), [])
        }))

      it.effect("relays a message started by a deposit's L2 call in the same flush", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithRoutes)
          yield* installMailbox(devnet.op, mail.echoOp)
          yield* installMailbox(devnet.l1, mail.echoL1)
          yield* deposit(devnet.l1, op.l2[901].l1Contracts.portal, {
            to: mail.echoOp,
            value: parseEther("0"),
            data: encodeFunctionData({ abi: mailboxAbi, functionName: "dispatch", args: [mail.echoL1, "0xabcd"] })
          })
          const deliveries = yield* devnet.relayer.flush({ route: ["l1->op", "echo"] })
          assert.deepStrictEqual(deliveries.map((delivery) => delivery.message.route), ["l1->op", "echo"])
          assert.isTrue(yield* delivered(devnet.l1, mail.echoL1, BigInt(0)))
        }))

      it.effect("fails a flush that never settles", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithRoutes)
          yield* installMailbox(devnet.l1, mail.loop)
          yield* dispatch(devnet.l1, mail.loop, "0x")
          const reason = reasonOf(yield* Effect.exit(devnet.relayer.flush({ route: "loop" })))
          assert.strictEqual(reason?._tag, "RelayFailed")
          assert.strictEqual(reason?.phase, "loop")
        }))
    }
  )
})
