/**
 * @since 0.0.1
 */
import type { DevnetRpcSchema } from "../schema.ts"

type Method = DevnetRpcSchema[number]["Method"]

/**
 * Every method of `DevnetRpcSchema`, at run time, for the test that sends each to a real anvil.
 *
 * @internal
 */
export const rpcMethods = [
  "anvil_addBalance",
  "anvil_dealERC20",
  "anvil_setERC20Allowance",
  "anvil_autoImpersonateAccount",
  "anvil_impersonateSignature",
  "anvil_mine_detailed",
  "anvil_getIntervalMining",
  "anvil_setMiningPaused",
  "anvil_getMiningPaused",
  "anvil_setTime",
  "anvil_getGenesisTime",
  "anvil_getLastBlockWallTime",
  "anvil_setNextBlockPrevRandao",
  "anvil_setNextBlockParentBeaconBlockRoot",
  "anvil_setChainId",
  "anvil_dropAllTransactions",
  "anvil_removePoolTransactions",
  "txpool_contentFrom",
  "debug_clearTxpool",
  "anvil_reorg",
  "anvil_rollback",
  "anvil_nodeInfo",
  "anvil_metadata",
  "anvil_getBlobByHash",
  "anvil_getBlobsByTransactionHash",
  "eth_sendTransactionSync",
  "eth_sendRawTransactionConditional",
  "eth_resend",
  "eth_callMany",
  "eth_callBundle",
  "debug_traceTransaction",
  "debug_traceCall",
  "anvil_dealTIP20",
  "anvil_setFeeToken",
  "anvil_setValidatorFeeToken",
  "anvil_setFeeAmmLiquidity",
  "anvil_tempoCreateToken",
  "anvil_tempoConsensusIdentity",
  "anvil_tempoRotateConsensusIdentity",
  "consensus_getFinalization",
  "consensus_getLatest",
  "eth_signRawTransaction",
  "anvil_classifyTransaction",
  "trace_block",
  "trace_blockOpcodeGas",
  "trace_call",
  "trace_callMany",
  "trace_filter",
  "trace_get",
  "trace_rawTransaction",
  "trace_replayBlockTransactions",
  "trace_replayTransaction",
  "trace_transaction",
  "trace_transactionOpcodeGas",
  "ots_getApiLevel",
  "ots_getBlockDetails",
  "ots_getBlockDetailsByHash",
  "ots_getBlockTransactions",
  "ots_getContractCreator",
  "ots_getInternalOperations",
  "ots_getTransactionBySenderAndNonce",
  "ots_getTransactionError",
  "ots_hasCode",
  "ots_searchTransactionsAfter",
  "ots_searchTransactionsBefore",
  "ots_traceTransaction",
  "erigon_getHeaderByNumber",
  "debug_getRawHeader",
  "debug_getRawBlock",
  "debug_getRawTransaction",
  "debug_getRawReceipts",
  "debug_getRawTransactions",
  "debug_codeByHash",
  "debug_accountInfoAt",
  "debug_executionWitness",
  "eth_getBlockAccessList",
  "eth_getBlockAccessListByBlockHash",
  "eth_getBlockAccessListByBlockNumber",
  "eth_getBlockAccessListRaw"
] as const satisfies ReadonlyArray<Method>

// Fails to compile when the schema gains a method this list lacks.
const complete: [Exclude<Method, (typeof rpcMethods)[number]>] extends [never] ? true : never = true
void complete
