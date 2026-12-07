/**
 * The JSON-RPC methods of anvil 1.10.1 that viem's `TestRpcSchema` lacks, so `client.request` types them.
 *
 * It covers every method behind `client.devnet.*` and the namespaces devnet has no action for (`trace_*`, `ots_*`,
 * `debug_getRaw*`, block access lists), whose parameters and results are typed loosely: they are for tools that know
 * their shapes. A test sends every method to a real anvil and checks none is unknown to it.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type {
  Address,
  BlockTag,
  Hash,
  Hex,
  Quantity,
  RpcBlock,
  RpcStateOverride,
  RpcTransaction,
  RpcTransactionReceipt,
  RpcTransactionRequest
} from "viem"

type BlockId = Quantity | BlockTag | Hash
type Loose = ReadonlyArray<unknown>

type Entry<M extends string, P, R> = { Method: M; Parameters: P; ReturnType: R }

/**
 * The anvil methods devnet's actions send, beyond viem's `TestRpcSchema<"anvil">`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type AnvilRpcSchema = [
  Entry<"anvil_addBalance", [address: Address, value: Quantity], null>,
  Entry<"anvil_dealERC20", [holder: Address, token: Address, amount: Quantity], null>,
  Entry<"anvil_setERC20Allowance", [owner: Address, spender: Address, token: Address, amount: Quantity], null>,
  Entry<"anvil_autoImpersonateAccount", [enabled: boolean], null>,
  Entry<"anvil_impersonateSignature", [[signature: Hex, address: Address]], null>,
  Entry<"anvil_mine_detailed", [{ blocks?: number; timestamp?: number }], Array<RpcBlock>>,
  Entry<"anvil_getIntervalMining", [], number | null>,
  Entry<"anvil_setMiningPaused", [paused: boolean], null>,
  Entry<"anvil_getMiningPaused", [], boolean>,
  Entry<"anvil_setTime", [timestamp: number], number>,
  Entry<"anvil_getGenesisTime", [], number>,
  Entry<"anvil_getLastBlockWallTime", [], number>,
  Entry<"anvil_setNextBlockPrevRandao", [value: Hash], null>,
  Entry<"anvil_setNextBlockParentBeaconBlockRoot", [root: Hash], null>,
  Entry<"anvil_setChainId", [id: number], null>,
  Entry<"anvil_dropAllTransactions", [], null>,
  Entry<"anvil_removePoolTransactions", [sender: Address], null>,
  Entry<"txpool_contentFrom", [address: Address], {
    pending: Record<string, RpcTransaction>
    queued: Record<string, RpcTransaction>
  }>,
  Entry<"debug_clearTxpool", [], null>,
  Entry<"anvil_reorg", [depth: number, transactions: Array<[Hex | RpcTransactionRequest, number]>], null>,
  Entry<"anvil_rollback", [depth?: number], null>,
  Entry<"anvil_nodeInfo", [], Record<string, unknown>>,
  Entry<"anvil_metadata", [], Record<string, unknown>>,
  Entry<"anvil_getBlobByHash", [hash: Hash], Hex | null>,
  Entry<"anvil_getBlobsByTransactionHash", [hash: Hash], Array<Hex> | null>,
  Entry<"eth_sendTransactionSync", [transaction: RpcTransactionRequest], RpcTransactionReceipt>,
  Entry<"eth_sendRawTransactionConditional", [transaction: Hex, conditions: Record<string, unknown>], Hash>,
  Entry<"eth_resend", [transaction: RpcTransactionRequest, gasPrice?: Quantity, gas?: Quantity], Hash>,
  Entry<
    "eth_callMany",
    [
      bundles: Array<{ transactions: Array<RpcTransactionRequest> }>,
      context?: { blockNumber?: BlockId; transactionIndex?: number },
      stateOverride?: RpcStateOverride
    ],
    Array<Array<{ value?: Hex; error?: string }>>
  >,
  Entry<"eth_callBundle", [bundle: { txs: Array<Hex>; blockNumber: Quantity; stateBlockNumber: BlockId }], unknown>,
  Entry<"debug_traceTransaction", [hash: Hash, options?: { tracer?: string; tracerConfig?: unknown }], unknown>,
  Entry<
    "debug_traceCall",
    [transaction: RpcTransactionRequest, block?: BlockId, options?: { tracer?: string; tracerConfig?: unknown }],
    unknown
  >
]

/**
 * The Tempo methods behind `client.devnet.tempo.*`, valid on Tempo nodes only.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type TempoRpcSchema = [
  Entry<"anvil_dealTIP20", [holder: Address, token: Address, amount: Quantity], null>,
  Entry<"anvil_setFeeToken", [account: Address, token: Address], null>,
  Entry<"anvil_setValidatorFeeToken", [validator: Address, token: Address], null>,
  Entry<"anvil_setFeeAmmLiquidity", [userToken: Address, validatorToken: Address, amount: Quantity], null>,
  Entry<"anvil_tempoCreateToken", [request: Record<string, unknown>], Address>,
  Entry<"anvil_tempoConsensusIdentity", [], Record<string, unknown>>,
  Entry<"anvil_tempoRotateConsensusIdentity", [], Record<string, unknown>>,
  Entry<"consensus_getFinalization", [query: "latest" | { height: number }], unknown>,
  Entry<"consensus_getLatest", [], unknown>,
  Entry<"eth_signRawTransaction", [transaction: Hex], Hex>,
  Entry<"anvil_classifyTransaction", [transaction: Hex], Record<string, unknown>>
]

/**
 * The namespaces devnet has no action for, typed loosely.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type RawRpcSchema = [
  Entry<"trace_block", Loose, unknown>,
  Entry<"trace_blockOpcodeGas", Loose, unknown>,
  Entry<"trace_call", Loose, unknown>,
  Entry<"trace_callMany", Loose, unknown>,
  Entry<"trace_filter", Loose, unknown>,
  Entry<"trace_get", Loose, unknown>,
  Entry<"trace_rawTransaction", Loose, unknown>,
  Entry<"trace_replayBlockTransactions", Loose, unknown>,
  Entry<"trace_replayTransaction", Loose, unknown>,
  Entry<"trace_transaction", Loose, unknown>,
  Entry<"trace_transactionOpcodeGas", Loose, unknown>,
  Entry<"ots_getApiLevel", [], number>,
  Entry<"ots_getBlockDetails", Loose, unknown>,
  Entry<"ots_getBlockDetailsByHash", Loose, unknown>,
  Entry<"ots_getBlockTransactions", Loose, unknown>,
  Entry<"ots_getContractCreator", [address: Address], { hash: Hash; creator: Address } | null>,
  Entry<"ots_getInternalOperations", Loose, unknown>,
  Entry<"ots_getTransactionBySenderAndNonce", [sender: Address, nonce: number], Hash | null>,
  Entry<"ots_getTransactionError", [hash: Hash], Hex>,
  Entry<"ots_hasCode", [address: Address, block: BlockId], boolean>,
  Entry<"ots_searchTransactionsAfter", Loose, unknown>,
  Entry<"ots_searchTransactionsBefore", Loose, unknown>,
  Entry<"ots_traceTransaction", Loose, unknown>,
  Entry<"erigon_getHeaderByNumber", Loose, unknown>,
  Entry<"debug_getRawHeader", [block: BlockId], Hex>,
  Entry<"debug_getRawBlock", [block: BlockId], Hex>,
  Entry<"debug_getRawTransaction", [hash: Hash], Hex | null>,
  Entry<"debug_getRawReceipts", [block: BlockId], Array<Hex>>,
  Entry<"debug_getRawTransactions", [block: BlockId], Array<Hex>>,
  Entry<"debug_codeByHash", Loose, unknown>,
  Entry<"debug_accountInfoAt", Loose, unknown>,
  Entry<"debug_executionWitness", Loose, unknown>,
  Entry<"eth_getBlockAccessList", Loose, unknown>,
  Entry<"eth_getBlockAccessListByBlockHash", Loose, unknown>,
  Entry<"eth_getBlockAccessListByBlockNumber", Loose, unknown>,
  Entry<"eth_getBlockAccessListRaw", Loose, unknown>
]

/**
 * Every method devnet types on top of viem's `TestRpcSchema<"anvil">`.
 *
 * **Example** (A raw Otterscan request)
 *
 * ```ts
 * const creator = await client.request({ method: "ots_getContractCreator", params: [address] })
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DevnetRpcSchema = [...AnvilRpcSchema, ...TempoRpcSchema, ...RawRpcSchema]
