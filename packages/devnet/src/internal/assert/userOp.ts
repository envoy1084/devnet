/**
 * Reading a user operation's outcome from the chain: its `UserOperationEvent`, its revert reason and the logs its
 * execution emitted, from the EntryPoint events every version (v0.6–v0.9) shares. No bundler client is needed.
 *
 * @since 0.0.1
 */
import {
  type Address,
  type Client,
  type Hash,
  type Hex,
  type Log,
  parseAbi,
  parseEventLogs,
  type PublicClient,
  toEventSelector
} from "viem"

const entryPointEvents = parseAbi([
  "event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)",
  "event UserOperationRevertReason(bytes32 indexed userOpHash, address indexed sender, uint256 nonce, bytes revertReason)",
  "event BeforeExecution()"
])

const entryPoints: ReadonlyArray<Address> = [
  "0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789",
  "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
  "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108",
  "0x433709009B8330FDa32311DF1C2AFA402eD8D009"
]

const userOperationEvent = toEventSelector(entryPointEvents[0])
const beforeExecution = toEventSelector(entryPointEvents[2])

/**
 * A user operation: its hash, a receipt (viem's, or anything with `userOpHash`), what `sendUserOperation` returns, or
 * a promise or function of one of those.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type UserOpLike =
  | Hash
  | { readonly userOpHash: Hash }
  | { readonly hash: Hash; readonly receipt: unknown }
  | Promise<Hash | { readonly userOpHash: Hash } | { readonly hash: Hash; readonly receipt: unknown }>
  | (() => Promise<Hash | { readonly userOpHash: Hash } | { readonly hash: Hash; readonly receipt: unknown }>)

/**
 * A user operation's outcome as its EntryPoint recorded it, and the logs its own execution emitted.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface UserOpOutcome {
  readonly userOpHash: Hash
  readonly entryPoint: Address
  readonly sender: Address
  readonly paymaster: Address
  readonly nonce: bigint
  readonly success: boolean
  readonly actualGasCost: bigint
  readonly actualGasUsed: bigint
  readonly transactionHash: Hash
  /** The call's revert data, when it reverted. */
  readonly revertData: Hex | undefined
  /** The logs of this operation's execution only, not of other operations in its bundle. */
  readonly logs: ReadonlyArray<Log>
}

const hashOf = async (op: UserOpLike): Promise<Hash> => {
  const value = typeof op === "function" ? await op() : await op
  if (typeof value === "string") return value
  return "userOpHash" in value ? value.userOpHash : value.hash
}

/**
 * Finds a user operation's `UserOperationEvent` and the logs of its execution; `undefined` when no EntryPoint
 * recorded it.
 *
 * @internal
 */
export const outcomeOf = async (
  client: Client,
  op: UserOpLike,
  entryPoint?: Address | undefined
): Promise<UserOpOutcome | undefined> => {
  const userOpHash = await hashOf(op)
  const publicClient = client as PublicClient
  const found = await publicClient.getLogs({
    address: entryPoint === undefined ? [...entryPoints] : [entryPoint],
    event: entryPointEvents[0],
    args: { userOpHash },
    fromBlock: "earliest",
    toBlock: "latest"
  })
  const event = found.at(-1)
  if (event === undefined) return undefined
  const receipt = await publicClient.getTransactionReceipt({ hash: event.transactionHash })
  const own = receipt.logs.findIndex((log) => log.logIndex === event.logIndex)
  // The op's execution logs follow BeforeExecution or the previous op's UserOperationEvent, from the same EntryPoint.
  const boundaries = receipt.logs.slice(0, own).map((log, index) => ({ log, index })).filter(({ log }) =>
    log.address.toLowerCase() === event.address.toLowerCase() &&
    (log.topics[0] === userOperationEvent || log.topics[0] === beforeExecution)
  )
  const start = (boundaries.at(-1)?.index ?? -1) + 1
  const logs = receipt.logs.slice(start, own).filter((log) => log.address.toLowerCase() !== event.address.toLowerCase())
  const reason = parseEventLogs({
    abi: entryPointEvents,
    eventName: "UserOperationRevertReason",
    logs: receipt.logs
  }).find((log) => log.args.userOpHash === userOpHash)
  return {
    userOpHash,
    entryPoint: event.address,
    sender: event.args.sender!,
    paymaster: event.args.paymaster!,
    nonce: event.args.nonce!,
    success: event.args.success!,
    actualGasCost: event.args.actualGasCost!,
    actualGasUsed: event.args.actualGasUsed!,
    transactionHash: event.transactionHash,
    revertData: reason?.args.revertReason,
    logs
  }
}
