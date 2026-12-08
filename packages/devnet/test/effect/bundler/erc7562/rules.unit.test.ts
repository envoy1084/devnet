import { assert, describe, it } from "@effect/vitest"
import { violation } from "devnet/effect/internal/bundler/erc7562/messages"
import type { CodeAccess } from "devnet/effect/internal/bundler/erc7562/rawTrace"
import { evaluate, type RuleContext } from "devnet/effect/internal/bundler/erc7562/rules"
import type { Entity, Frame, ValidationTrace } from "devnet/effect/internal/bundler/erc7562/trace"
import { encodeAbiParameters, type Hex, keccak256, toFunctionSelector } from "viem"

const entryPoint: Hex = "0x0000000071727de22e5e9d8baf0edac6f37da032"
const sender: Hex = "0x1111111111111111111111111111111111111111"
const factory: Hex = "0x2222222222222222222222222222222222222222"
const paymaster: Hex = "0x3333333333333333333333333333333333333333"
const other: Hex = "0x4444444444444444444444444444444444444444"

const context = (overrides: Partial<RuleContext> = {}): RuleContext => ({
  entryPoint,
  sender,
  factory: undefined,
  paymaster: undefined,
  staked: { account: false, factory: false, paymaster: false, aggregator: false },
  senderExists: true,
  precompiles: new Set([BigInt(1)]),
  paymasterContext: "0x",
  ...overrides
})

const frame = (fields: Partial<Frame> & Pick<Frame, "index" | "parent" | "to">): Frame => ({
  type: "CALL",
  from: entryPoint,
  input: "0x",
  value: null,
  outcome: "ok",
  steps: 10,
  opcodes: {},
  gasNotBeforeCall: false,
  reads: [],
  writes: [],
  transientReads: [],
  transientWrites: [],
  code: [],
  depth: fields.parent < 0 ? 1 : 2,
  context: fields.to,
  ...fields
})

// One phase: the EntryPoint's call into `entity` at `address`, and what that call made.
const phase = (
  entity: Entity,
  address: Hex,
  inner: ReadonlyArray<Omit<Partial<Frame>, "index" | "parent"> & Pick<Frame, "to">> = [],
  root: Partial<Frame> = {},
  extra: Partial<ValidationTrace> = {}
): ValidationTrace => {
  const entry = frame({ index: 0, parent: -1, to: address, ...root })
  const frames = [
    entry,
    ...inner.map((fields, index) => frame({ from: address, ...fields, index: index + 1, parent: 0 }))
  ]
  return {
    frames,
    phases: [{ entity, frames }],
    keccak: [],
    delegated: [],
    steps: 0,
    output: "0x",
    reverted: false,
    ...extra
  }
}

const rules = (trace: ValidationTrace, overrides?: Partial<RuleContext>) =>
  evaluate(trace, context(overrides)).map((found) => found.rule)

const codeAccess = (address: Hex, opcode: string, next: string, hasCode = true): CodeAccess => ({
  opcode,
  address,
  hasCode,
  next
})

describe("ERC-7562 rules (pure)", () => {
  it("OP-051: EXTCODESIZE ISZERO on the EntryPoint is the only code access allowed (OP-054)", () => {
    assert.deepStrictEqual(
      rules(phase("account", sender, [], { code: [codeAccess(entryPoint, "EXTCODESIZE", "ISZERO")] })),
      []
    )
    assert.deepStrictEqual(
      rules(phase("account", sender, [], { code: [codeAccess(entryPoint, "EXTCODESIZE", "DUP1")] })),
      [
        "OP-054"
      ]
    )
    assert.deepStrictEqual(
      rules(phase("account", sender, [], { code: [codeAccess(entryPoint, "EXTCODEHASH", "ISZERO")] })),
      [
        "OP-054"
      ]
    )
  })

  it("OP-052/053/055: the sender pays, deposits and increments its nonce; anything else on the EntryPoint is OP-054", () => {
    const transfer = { to: entryPoint, input: "0x" as Hex, value: "0x5" as Hex, from: sender }
    const deposit = (beneficiary: Hex, from: Hex) => ({
      to: entryPoint,
      input: `${toFunctionSelector("depositTo(address)")}${
        encodeAbiParameters([{ type: "address" }], [beneficiary]).slice(2)
      }` as Hex,
      value: "0x1" as Hex,
      from
    })
    const increment = {
      to: entryPoint,
      input: `${toFunctionSelector("incrementNonce(uint192)")}${"0".repeat(64)}` as Hex,
      from: sender
    }

    assert.deepStrictEqual(rules(phase("account", sender, [transfer, deposit(sender, sender), increment])), [])
    assert.deepStrictEqual(rules(phase("factory", factory, [deposit(sender, factory)]), { factory }), [])
    assert.deepStrictEqual(rules(phase("factory", factory, [deposit(factory, factory)]), { factory }), ["OP-054"])
    assert.deepStrictEqual(rules(phase("paymaster", paymaster, [{ ...transfer, from: paymaster }]), { paymaster }), [
      "OP-054"
    ])
  })

  it("OP-032: the sender may CREATE when the operation has a factory, a utility contract may not", () => {
    const create = (from: Hex) => ({ type: "CREATE", to: other, from })
    const withFactory = { factory, senderExists: false }

    assert.deepStrictEqual(rules(phase("account", sender, [create(sender)]), withFactory), [])
    assert.deepStrictEqual(rules(phase("account", sender, [create(sender)])), ["OP-011"])
    const viaUtility = phase("account", sender, [{ to: other, from: sender }])
    const nested = frame({
      index: 2,
      parent: 1,
      to: "0x5555555555555555555555555555555555555555",
      type: "CREATE",
      from: other
    })
    const trace = {
      ...viaUtility,
      frames: [...viaUtility.frames, nested],
      phases: [{ entity: "account" as const, frames: [...viaUtility.frames, nested] }]
    }
    assert.deepStrictEqual(rules(trace, withFactory), ["OP-011"])
  })

  it("STO-021/022: the sender's associated storage needs a deployed sender or a staked factory", () => {
    const mappingKey = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [sender, BigInt(3)])
    const slot = keccak256(mappingKey)
    const read = phase("factory", factory, [{ to: other, reads: [slot] }], {}, { keccak: [mappingKey] })

    assert.deepStrictEqual(rules(read, { factory, senderExists: false }), ["STO-022"])
    assert.deepStrictEqual(
      rules(read, {
        factory,
        senderExists: false,
        staked: { account: false, factory: true, paymaster: false, aggregator: false }
      }),
      []
    )
    assert.deepStrictEqual(rules({ ...read, phases: [{ ...read.phases[0]!, entity: "account" }] }), [])
  })

  it("associated storage reaches 128 slots past the mapping's base, not 129", () => {
    const mappingKey = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [paymaster, BigInt(1)])
    const base = BigInt(keccak256(mappingKey))
    const at = (offset: number) =>
      phase("paymaster", paymaster, [{ to: other, writes: [`0x${(base + BigInt(offset)).toString(16)}` as Hex] }], {}, {
        keccak: [mappingKey]
      })
    const staked = { paymaster, staked: { account: false, factory: false, paymaster: true, aggregator: false } }

    assert.deepStrictEqual(rules(at(128), staked), [])
    assert.deepStrictEqual(rules(at(129), staked), ["STO-033"])
  })

  it("AUTH-030: a delegated account other than the sender is off limits; the sender itself is not", () => {
    assert.deepStrictEqual(rules(phase("account", sender, [{ to: other }], {}, { delegated: [other] })), ["AUTH-030"])
    assert.deepStrictEqual(
      rules(phase("paymaster", paymaster, [{ to: sender }], {}, { delegated: [sender] }), { paymaster }),
      []
    )
  })

  it("OP-041/042: code-less targets are forbidden, except the sender in the factory's phase", () => {
    const missing = codeAccess(sender, "EXTCODESIZE", "SWAP1", false)

    assert.deepStrictEqual(
      rules(phase("factory", factory, [], { code: [missing] }), { factory, senderExists: false }),
      []
    )
    assert.deepStrictEqual(rules(phase("paymaster", paymaster, [], { code: [missing] }), { paymaster }), ["OP-041"])
    assert.deepStrictEqual(rules(phase("account", sender, [{ to: other, steps: 0 }])), ["OP-041"])
  })

  it("OP-013: an unassigned opcode", () => {
    assert.deepStrictEqual(rules(phase("account", sender, [], { opcodes: { UNDEFINED: 1 } })), ["OP-013"])
  })

  it("a rule staking would lift answers -32505; a write to a non-entity contract stays -32502", () => {
    const read = violation("STO-033", "paymaster", { access: "read", address: other, slot: "0x1" })
    const write = violation("STO-033", "paymaster", { access: "write", address: other, slot: "0x1" })

    assert.strictEqual(read.code, -32505)
    assert.strictEqual(read.message, `paymaster must be staked: read of slot 0x1 in ${other} (STO-033)`)
    assert.strictEqual(write.code, -32502)
    assert.strictEqual(write.message, `paymaster has forbidden write of slot 0x1 in ${other} (STO-033)`)
    assert.strictEqual(
      violation("OP-011", "factory", { opcode: "NUMBER" }).message,
      "factory uses banned opcode: NUMBER (OP-011)"
    )
  })
})
