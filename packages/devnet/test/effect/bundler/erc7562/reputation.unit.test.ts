import { assert, describe, it } from "@effect/vitest"
import {
  countersOf,
  defaultLimits,
  dump,
  replace,
  statusOf,
  update
} from "devnet/effect/internal/bundler/erc7562/reputation"

const entryPoint = "0x0000000071727de22e5e9d8baf0edac6f37da032"
const paymaster = "0x00000000000000000000000000000000000000a1"
const hour = BigInt(3600)
const start = BigInt(1_700_000_000)

describe("ERC-7562 reputation (pure)", () => {
  it("decays both counters by 23/24 per whole hour of chain time", () => {
    const reputation = replace(new Map(), entryPoint, [{ address: paymaster, opsSeen: 1000, opsIncluded: 240 }], start)
    const at = (hours: number, extra = BigInt(0)) =>
      countersOf(reputation, entryPoint, paymaster, start + BigInt(hours) * hour + extra)

    assert.deepStrictEqual(at(0, BigInt(3599)), { opsSeen: 1000, opsIncluded: 240 })
    assert.deepStrictEqual(at(1), { opsSeen: 958, opsIncluded: 230 })
    assert.deepStrictEqual(at(24), { opsSeen: 353, opsIncluded: 80 })
    assert.deepStrictEqual(at(96), { opsSeen: 6, opsIncluded: 0 })
  })

  it("is banned past BAN_SLACK and throttled past THROTTLING_SLACK of maxSeen over opsIncluded", () => {
    assert.strictEqual(statusOf({ opsSeen: 1000, opsIncluded: 0 }, defaultLimits), "banned")
    assert.strictEqual(statusOf({ opsSeen: 510, opsIncluded: 0 }, defaultLimits), "banned")
    assert.strictEqual(statusOf({ opsSeen: 509, opsIncluded: 0 }, defaultLimits), "throttled")
    assert.strictEqual(statusOf({ opsSeen: 110, opsIncluded: 0 }, defaultLimits), "throttled")
    assert.strictEqual(statusOf({ opsSeen: 109, opsIncluded: 0 }, defaultLimits), "ok")
    assert.strictEqual(statusOf({ opsSeen: 1000, opsIncluded: 89 }, defaultLimits), "throttled")
    assert.strictEqual(statusOf({ opsSeen: 1000, opsIncluded: 90 }, defaultLimits), "ok")
  })

  it("updates decay first, and the decayed time keeps whole hours", () => {
    const seen = update(new Map(), entryPoint, [paymaster], start, (counters) => ({ ...counters, opsSeen: 48 }))
    const later = update(seen, entryPoint, [paymaster], start + hour + BigInt(1800), (counters) => ({
      ...counters,
      opsSeen: counters.opsSeen + 1
    }))

    // 48 → 46 after one hour, then +1; the half hour left decays at the next whole hour.
    assert.deepStrictEqual(countersOf(later, entryPoint, paymaster, start + hour + BigInt(1800)), {
      opsSeen: 47,
      opsIncluded: 0
    })
    assert.deepStrictEqual(countersOf(later, entryPoint, paymaster, start + BigInt(2) * hour), {
      opsSeen: 45,
      opsIncluded: 0
    })
    assert.deepStrictEqual(dump(later, entryPoint, start + BigInt(2) * hour, defaultLimits), [
      { address: paymaster, opsSeen: 45, opsIncluded: 0, status: "ok" }
    ])
  })
})
