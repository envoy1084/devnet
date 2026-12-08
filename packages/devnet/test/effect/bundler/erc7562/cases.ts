/**
 * The ERC-7562 scenario corpus: every probe action in every entity, staked and unstaked, with what ERC-7562 says
 * about it. Written for devnet from the ERC text (https://eips.ethereum.org/EIPS/eip-7562).
 */

export type Entity = "account" | "factory" | "paymaster"

/** `"ok"`, `"entrypoint"` when the EntryPoint itself refuses the operation, or the rule the validation breaks. */
export type Expectation = "ok" | "entrypoint" | string

export interface Case {
  readonly action: string
  readonly entity: Entity
  readonly staked: boolean
  readonly expect: Expectation
}

const banned = [
  "TIMESTAMP",
  "NUMBER",
  "COINBASE",
  "ORIGIN",
  "GASPRICE",
  "GASLIMIT",
  "BASEFEE",
  "PREVRANDAO",
  "BLOCKHASH",
  "BLOBBASEFEE",
  "BLOBHASH"
] as const

// What ERC-7562 allows each action in each entity. Storage and BALANCE rules depend on staking; the sender's own and
// associated storage is always the sender's to use (STO-010, STO-021).
const expectation = (action: string, entity: Entity, staked: boolean): Expectation => {
  if ((banned as ReadonlyArray<string>).includes(action)) return "OP-011"
  switch (action) {
    case "":
    case "GAS_CALL":
    case "precompile_ecrecover":
    case "precompile_p256":
      return "ok"
    case "GAS":
      return "OP-012"
    case "oog":
      return "entrypoint"
    case "oog_caught":
      return "OP-020"
    // CREATE is blocked (OP-011) and CREATE2 is the factory's one deployment of the sender (OP-031), unless a staked
    // factory uses them (EREP-060); the sender's own CREATE needs a factory in the operation (OP-032).
    case "CREATE":
      return entity === "factory" && staked ? "ok" : "OP-011"
    case "CREATE2":
      return entity === "factory" && staked ? "ok" : "OP-031"
    case "BALANCE":
    case "SELFBALANCE":
      return staked ? "ok" : "OP-080"
    case "call_codeless":
    case "extcodesize_codeless":
      return "OP-041"
    case "value_call":
      return "OP-061"
    case "precompile_unknown":
      return "OP-062"
    case "ep_balanceOf":
      return "OP-054"
    case "ep_depositTo":
      // Only the sender may deposit to itself (OP-052).
      return entity === "account" ? "ok" : "OP-054"
    case "own_read":
    case "own_write":
    case "TLOAD":
    case "TSTORE":
      return entity === "account" || staked ? "ok" : "STO-031"
    case "target_assoc_read":
    case "target_assoc_write":
    case "target_assoc_offset":
      return entity === "account" ? "ok" : staked ? "ok" : "STO-032"
    case "target_read":
    case "target_other_read":
      return staked ? "ok" : "STO-033"
    case "context":
      return staked ? "ok" : "EREP-050"
    default:
      throw new Error(`no expectation for ${action}`)
  }
}

const actions = [
  "",
  ...banned,
  "GAS",
  "GAS_CALL",
  "CREATE",
  "CREATE2",
  "BALANCE",
  "SELFBALANCE",
  "own_read",
  "own_write",
  "target_read",
  "target_assoc_read",
  "target_assoc_write",
  "target_assoc_offset",
  "target_other_read",
  "TLOAD",
  "TSTORE",
  "call_codeless",
  "extcodesize_codeless",
  "value_call",
  "precompile_ecrecover",
  "precompile_p256",
  "precompile_unknown",
  "ep_balanceOf",
  "ep_depositTo",
  "oog",
  "oog_caught"
] as const

/** Every case: each action in each entity, staked and unstaked, plus the paymaster's context. */
export const cases: ReadonlyArray<Case> = [
  ...(["account", "factory", "paymaster"] as const).flatMap((entity) =>
    [false, true].flatMap((staked) =>
      actions.map((action) => ({ action, entity, staked, expect: expectation(action, entity, staked) }))
    )
  ),
  { action: "context", entity: "paymaster", staked: false, expect: expectation("context", "paymaster", false) },
  { action: "context", entity: "paymaster", staked: true, expect: expectation("context", "paymaster", true) }
]
