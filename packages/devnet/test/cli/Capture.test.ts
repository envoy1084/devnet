import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"
import * as fs from "node:fs"

import { tokenAbi, tokenBytecode } from "../fixtures/contracts/token.ts"
import { config, run, workspace } from "./cli.test-utils.ts"

// The query stands in for the API key in a provider's URL; anvil ignores it.
const secret = "secret-api-key-0123456789"
const space = workspace()
const out = space.file("cache")
const capture = (...flags: ReadonlyArray<string>) =>
  run(["capture", config("capture"), "--out", out, "--load-env", space.file("capture.env"), ...flags], space.env)
// The same capture into a chain that starts at devnet's default genesis, not at the fork block's time.
const unaligned = () =>
  run(
    ["capture", config("capture"), "--out", space.file("unaligned"), "--load-env", space.file("unaligned.env")],
    space.env
  )

describe("devnet capture", () => {
  beforeAll(async () => {
    // The fork source is a devnet of its own with a token deployed; it stops once captured.
    await using source = await createDevnet(defineDevnet({ id: "capture-source", chains: { l1: ethereum() } }), {
      handleSignals: false
    })
    const hash = await source.l1.client.deployContract({ abi: tokenAbi, bytecode: tokenBytecode, chain: null })
    const { contractAddress, blockNumber } = await source.l1.client.waitForTransactionReceipt({ hash })
    const { timestamp } = await source.l1.client.getBlock({ blockNumber })
    const env =
      `CAPTURE_RPC=${source.l1.rpcUrl}/?apikey=${secret}\nCAPTURE_TOKEN=${contractAddress}\nCAPTURE_BLOCK=${blockNumber}\n`
    fs.writeFileSync(space.file("capture.env"), `${env}CAPTURE_TIME=${timestamp}\n`)
    fs.writeFileSync(space.file("unaligned.env"), env)
    const [captured, mismatched] = await Promise.all([capture(), unaligned()])
    fs.writeFileSync(space.file("captured.json"), JSON.stringify(captured))
    fs.writeFileSync(space.file("unaligned.json"), JSON.stringify(mismatched))
  })
  afterAll(() => space.remove())

  it("captures from the fork named in the env file, and never prints its URL", () => {
    const captured = JSON.parse(fs.readFileSync(space.file("captured.json"), "utf8")) as Awaited<ReturnType<typeof run>>
    assert.strictEqual(captured.code, 0, captured.stderr)
    assert.match(captured.stdout, /capture\s+l1\s+\w+\s+captured/)
    assert.notInclude(captured.stdout + captured.stderr, secret)
  })

  it("fails when the captured state's clock does not start at the fork block's time, and keeps no layer", () => {
    const mismatched = JSON.parse(fs.readFileSync(space.file("unaligned.json"), "utf8")) as Awaited<
      ReturnType<typeof run>
    >
    assert.strictEqual(mismatched.code, 1)
    assert.match(mismatched.stderr, /state of l1 starts at 1767225600, but the fork block \d+ is at 1767225612/)
    assert.include(mismatched.stderr, "genesisTimestamp")
    assert.notInclude(mismatched.stdout + mismatched.stderr, secret)
    assert.deepStrictEqual(fs.readdirSync(space.file("unaligned")).filter((name) => !name.startsWith(".")), [])
  })

  it("verifies the cached capture without any RPC", async () => {
    // The source devnet is stopped: a capture that needed the fork would fail.
    const verified = await capture("--verify-only")
    assert.strictEqual(verified.code, 0, verified.stderr)
  })

  it("keeps the cached capture when a refresh cannot reach the fork", async () => {
    // The source devnet is stopped, so the refresh fails; the capture set aside comes back.
    const refreshed = await capture("--refresh")
    assert.strictEqual(refreshed.code, 1)
    const verified = await capture("--verify-only")
    assert.strictEqual(verified.code, 0, verified.stderr)
  })

  it("fails verification when nothing was captured", async () => {
    const missing = await run(["capture", config("capture"), "--out", space.file("empty"), "--verify-only"], space.env)
    assert.strictEqual(missing.code, 1)
    assert.include(missing.stderr, "capture --verify-only: failed")
  })
})
