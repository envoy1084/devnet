import { type Case, cases } from "../effect/bundler/erc7562/cases.ts"
import { caseName } from "../effect/bundler/erc7562/probes.ts"

const blob = new Set(["BLOBHASH", "BLOBBASEFEE"])

// Why Alto 0.0.21 in safe mode answers differently, and which corpus cases each reason covers.
const reasons: ReadonlyArray<readonly [(scenario: Case) => boolean, string]> = [
  [
    (scenario) =>
      scenario.staked &&
      ((scenario.expect === "OP-011" && scenario.action !== "CREATE") || scenario.expect === "OP-012"),
    "Alto 0.0.21 exempts staked entities from the opcode bans; ERC-7562's OP-011 and OP-012 apply to every entity"
  ],
  [
    (scenario) => !scenario.staked && blob.has(scenario.action),
    "Alto 0.0.21's banned opcodes predate BLOBHASH and BLOBBASEFEE (OP-011)"
  ],
  [
    (scenario) => scenario.action === "oog_caught",
    "Alto 0.0.21 does not flag an out-of-gas revert caught inside a call (OP-020)"
  ],
  [
    (scenario) => scenario.entity === "factory" && !scenario.staked && scenario.action === "CREATE",
    "Alto 0.0.21 lets an unstaked factory CREATE; only a staked one may (OP-011, EREP-060)"
  ],
  [
    (scenario) => scenario.entity !== "account" && scenario.action === "ep_depositTo",
    "Alto 0.0.21 lets a factory or paymaster deposit to itself; OP-052 allows only depositTo(sender)"
  ],
  [
    (scenario) => scenario.entity === "factory" && scenario.staked && scenario.action === "CREATE2",
    "Alto 0.0.21 refuses a staked factory's second CREATE2, which EREP-060 allows"
  ],
  [
    (scenario) => scenario.entity === "paymaster" && scenario.action === "oog",
    "Alto answers the paymaster's AA33 with -32500; ERC-7769 gives a paymaster's rejection -32501"
  ],
  [
    (scenario) => scenario.action === "context" && !scenario.staked,
    "Alto 0.0.21 lets an unstaked paymaster return a context (EREP-050)"
  ]
]

/**
 * Where Alto 0.0.21 in safe mode answers an ERC-7562 corpus case differently from the dev bundler in `full` mode
 * (acceptance or ERC-7769 code), by case name, with the reason. A case not listed must agree; a listed case that
 * agrees fails the differential too, so the list stays true.
 */
export const divergences: Readonly<Record<string, string>> = Object.fromEntries(
  cases.flatMap((scenario) => {
    const reason = reasons.find(([applies]) => applies(scenario))
    return reason === undefined ? [] : [[caseName(scenario), reason[1]]]
  })
)
