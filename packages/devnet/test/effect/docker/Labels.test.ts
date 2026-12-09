import { assert, describe, it } from "@effect/vitest"
import { labelFilter } from "devnet/effect/internal/docker/client"
import { labelsFor } from "devnet/effect/internal/docker/labels"
import { isStale } from "devnet/effect/internal/docker/sweep"
import { spawnSync } from "node:child_process"
import * as Os from "node:os"

const host = Os.hostname()
const now = Date.parse("2026-12-08T12:00:00Z")
const settings = { host, current: "current-session" }

describe("Docker labels and staleness", () => {
  it("filters by label value, or by the label alone", () => {
    assert.deepStrictEqual(JSON.parse(labelFilter({ "devnet.session": "s1", "devnet.source": true })), {
      label: ["devnet.session=s1", "devnet.source"]
    })
  })

  it("labels a resource with the session, owner, source, host, time to live and version", () => {
    const labels = labelsFor({ source: "chain/l1", chain: "l1", ttlSeconds: 60 })

    assert.strictEqual(labels["devnet.owner-pid"], String(process.pid))
    assert.strictEqual(labels["devnet.source"], "chain/l1")
    assert.strictEqual(labels["devnet.host"], host)
    assert.strictEqual(labels["devnet.ttl"], "60")
    assert.match(labels["devnet.version"]!, /^\d+\.\d+\.\d+/)
  })

  it("is stale when its owner on this host is gone or its time to live has passed, never when current", () => {
    const dead = spawnSync("true").pid!
    const fresh = new Date(now - 1_000).toISOString()
    const old = new Date(now - 2 * 86_400_000).toISOString()
    const labels = (overrides: Record<string, string>) => ({
      "devnet.session": "other",
      "devnet.owner-pid": String(process.pid),
      "devnet.host": host,
      "devnet.created": fresh,
      "devnet.ttl": "86400",
      ...overrides
    })

    assert.isFalse(isStale(labels({}), now, settings))
    assert.isTrue(isStale(labels({ "devnet.owner-pid": String(dead) }), now, settings))
    // Another host's owner cannot be checked: only its time to live counts.
    assert.isFalse(isStale(labels({ "devnet.owner-pid": String(dead), "devnet.host": "elsewhere" }), now, settings))
    assert.isTrue(isStale(labels({ "devnet.host": "elsewhere", "devnet.created": old }), now, settings))
    assert.isTrue(isStale(labels({}), now, { ...settings, olderThanMs: 500 }))
    // A live owner on this host keeps its session past the label's time to live (a long-running `devnet up`).
    assert.isFalse(isStale(labels({ "devnet.created": old }), now, settings))
    assert.isFalse(isStale(labels({ "devnet.session": "current-session", "devnet.created": old }), now, settings))
  })
})
