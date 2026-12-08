import { assert, describe, layer } from "@effect/vitest"
import * as Devnet from "devnet/effect/Devnet"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { encodeFunctionData, parseAbi, parseEther } from "viem"
import { waitForTransactionReceipt } from "viem/actions"
import { extractTransactionDepositedLogs, getL2TransactionHashes } from "viem/op-stack"

import { anvilServices } from "../anvil.test-utils.ts"
import { alias, op, Plain } from "./relayer.test-utils.ts"

const portalAbi = parseAbi([
  "function depositTransaction(address _to, uint256 _value, uint64 _gasLimit, bool _isCreation, bytes _data) payable"
])
const bridgeAbi = parseAbi(["function bridgeETH(uint32 _minGasLimit, bytes _extraData) payable"])
const contracts = op.l2[901].l1Contracts
const recipient = "0x00000000000000000000000000000000000000d1"

describe("deposits", () => {
  layer(Layer.provideMerge(Devnet.layer(Plain), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      // An L1 deposit transaction, relayed by hand with `injectDeposit` from its log.
      const depositAndRelay = Effect.fnUntraced(
        function*(send: (l1: Devnet.Handle<typeof Plain>["l1"]) => Effect.Effect<`0x${string}`, unknown>) {
          const devnet = yield* Devnet.tag(Plain)
          const hash = yield* send(devnet.l1)
          const l1Receipt = yield* devnet.l1.use((client) =>
            waitForTransactionReceipt(client, { hash, pollingInterval: 50 })
          )
          const [log] = extractTransactionDepositedLogs(l1Receipt)
          const l2Receipt = yield* devnet.op.use((client) => client.devnet.injectDeposit({ log: log! }))
          return { devnet, l1Receipt, l2Receipt, log: log! }
        }
      )

      it.effect("credits a mint-only deposit, with the hash viem predicts", () =>
        Effect.gen(function*() {
          const before = yield* Devnet.tag(Plain).pipe(
            Effect.flatMap((devnet) => devnet.op.use((client) => client.getBalance({ address: recipient })))
          )
          const { devnet, l1Receipt, l2Receipt } = yield* depositAndRelay((l1) =>
            l1.use((client) =>
              client.writeContract({
                address: contracts.portal,
                abi: portalAbi,
                functionName: "depositTransaction",
                args: [recipient, parseEther("0.5"), BigInt(100_000), false, "0x"],
                value: parseEther("0.5"),
                chain: null
              })
            )
          )
          assert.strictEqual(l2Receipt.type, "deposit")
          assert.strictEqual(l2Receipt.status, "success")
          assert.strictEqual(l2Receipt.transactionHash, getL2TransactionHashes(l1Receipt)[0])
          const after = yield* devnet.op.use((client) => client.getBalance({ address: recipient }))
          assert.strictEqual(after - before, parseEther("0.5"))
        }))

      it.effect("bridges ETH through the L1 standard bridge by exactly the amount", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(Plain)
          const sender = devnet.l1.accounts[1]!.address
          const before = yield* devnet.op.use((client) => client.getBalance({ address: sender }))
          yield* depositAndRelay((l1) =>
            l1.use((client) =>
              client.writeContract({
                account: devnet.l1.accounts[1]!,
                address: contracts.l1StandardBridge,
                abi: bridgeAbi,
                functionName: "bridgeETH",
                args: [200_000, "0x"],
                value: parseEther("1"),
                chain: null
              })
            )
          )
          const after = yield* devnet.op.use((client) => client.getBalance({ address: sender }))
          assert.strictEqual(after - before, parseEther("1"))
        }))

      it.effect("aliases a contract depositor", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(Plain)
          // Forwards its calldata and value to the portal: CALLDATACOPY, then CALL(portal, callvalue).
          const forwarder = "0x00000000000000000000000000000000000f0a4d"
          yield* devnet.l1.use((client) =>
            client.setCode({ address: forwarder, bytecode: `0x365f5f375f5f365f3473${contracts.portal.slice(2)}5af100` })
          )
          const { l2Receipt, log } = yield* depositAndRelay((l1) =>
            l1.use((client) =>
              client.sendTransaction({
                to: forwarder,
                data: encodeFunctionData({
                  abi: portalAbi,
                  functionName: "depositTransaction",
                  args: [recipient, BigInt(0), BigInt(50_000), false, "0x"]
                }),
                // The forwarder ignores a failed call, so an estimate would stop at the first out-of-gas.
                gas: BigInt(500_000),
                chain: null
              })
            )
          )
          assert.strictEqual(log.args.from.toLowerCase(), alias(forwarder))
          assert.strictEqual(l2Receipt.from.toLowerCase(), alias(forwarder))
        }))

      it.effect("includes a reverting deposit, which still mints", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(Plain)
          const reverter = "0x00000000000000000000000000000000000000fd"
          yield* devnet.op.use((client) => client.setCode({ address: reverter, bytecode: "0x5f5ffd" }))
          const depositor = devnet.l1.accounts[2]!
          const before = yield* devnet.op.use((client) => client.getBalance({ address: depositor.address }))
          const { l2Receipt } = yield* depositAndRelay((l1) =>
            l1.use((client) =>
              client.writeContract({
                account: depositor,
                address: contracts.portal,
                abi: portalAbi,
                functionName: "depositTransaction",
                args: [reverter, parseEther("0.25"), BigInt(100_000), false, "0x"],
                value: parseEther("0.25"),
                chain: null
              })
            )
          )
          assert.strictEqual(l2Receipt.status, "reverted")
          const after = yield* devnet.op.use((client) => client.getBalance({ address: depositor.address }))
          assert.strictEqual(after - before, parseEther("0.25"))
        }))
    }
  )
})
