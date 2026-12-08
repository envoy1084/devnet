import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { superchain } from "devnet/modules/relayer"
import * as Effect from "effect/Effect"
import { type Hex, parseAbi, parseAbiItem, type TransactionReceipt } from "viem"
import { waitForTransactionReceipt } from "viem/actions"

import { mailboxAbi, mailboxBytecode } from "../fixtures/contracts/mailbox.ts"

/** The bundled superchain with two L2s, for the relayer tests. */
export const op = superchain({ l2: [901, 902] })

/** An L1 and two OP Stack L2s of the bundled superchain. */
export const chains = {
  l1: Chain.ethereum(op.l1),
  op: Chain.opStack({ parent: "l1", ...op.l2[901] }),
  op2: Chain.opStack({ parent: "l1", ...op.l2[902] })
} as const

/** A plain devnet over `chains`, without a relayer. */
export class Plain extends Devnet.make("relayer-plain").add(chains) {}

/** The L1 → L2 alias of a contract address (`OptimismPortal` aliases contract depositors). */
export const alias = (address: Hex): Hex =>
  `0x${
    ((BigInt(address) + BigInt("0x1111000000000000000000000000000000001111")) % (BigInt(1) << BigInt(160)))
      .toString(16)
      .padStart(40, "0")
  }`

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

/** Installs the Mailbox fixture's runtime code at `address` (deployed once to read it, then copied). */
export const installMailbox = Effect.fnUntraced(function*(chain: AnyChain, address: Hex) {
  const receipt = yield* mined(
    chain,
    (client) =>
      client.deployContract({ abi: mailboxAbi, bytecode: mailboxBytecode, account: chain.accounts[0]!, chain: null })
  )
  const code = (yield* chain.use((client) => client.getCode({ address: receipt.contractAddress! }))) as Hex
  yield* chain.use((client) => client.setCode({ address, bytecode: code }))
})

/** Sends `dispatch(to, data)` to a mailbox and waits for it. */
export const dispatch = (chain: AnyChain, mailbox: Hex, data: Hex) =>
  mined(chain, (client) =>
    client.writeContract({
      account: chain.accounts[0]!,
      address: mailbox,
      abi: mailboxAbi,
      functionName: "dispatch",
      args: ["0x00000000000000000000000000000000000000aa", data],
      chain: null
    }))

/** The `Dispatch` event of the Mailbox fixture. */
export const dispatchEvent = parseAbiItem("event Dispatch(uint256 indexed nonce, address to, bytes data)")

const portalAbi = parseAbi([
  "function depositTransaction(address _to, uint256 _value, uint64 _gasLimit, bool _isCreation, bytes _data) payable"
])

/** A deposit of `value` to `to` through `portal`, from the L1's first account. */
export const deposit = (
  l1: AnyChain,
  portal: Hex,
  request: { readonly to: Hex; readonly value: bigint; readonly data?: Hex | undefined }
) =>
  mined(l1, (client) =>
    client.writeContract({
      account: l1.accounts[0]!,
      address: portal,
      abi: portalAbi,
      functionName: "depositTransaction",
      args: [request.to, request.value, BigInt(500_000), false, request.data ?? "0x"],
      value: request.value,
      chain: null
    }))
