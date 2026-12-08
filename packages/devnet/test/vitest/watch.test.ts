import { assert, describe, it } from "@effect/vitest"
import * as Fs from "node:fs"
import * as Os from "node:os"
import * as Path from "node:path"
import { createVitest } from "vitest/node"

import { fixtureRoot } from "./fixtures.test-utils.ts"

const declaration = (chainId: number) =>
  `import { Chain, Devnet } from "devnet/effect"\n\n` +
  `export default class Watched extends Devnet.make("watched").add({ l1: Chain.ethereum({ chainId: ${chainId} }) }) {}\n`

describe("watch reruns", () => {
  it("revert the slot to its baseline, and rebuild when the declaration changes", async () => {
    const directory = Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-watch-"))
    const file = Path.join(directory, "devnet.ts")
    const out = Path.join(directory, "records.jsonl")
    Fs.writeFileSync(file, declaration(31337))
    Fs.writeFileSync(out, "")
    Object.assign(process.env, { DEVNET_FIXTURE_DECLARATION: file, DEVNET_FIXTURE_OUT: out })
    const vitest = await createVitest({ root: fixtureRoot("watch"), run: true, watch: false, reporters: [{}] } as never)
    try {
      await vitest.start()
      const specifications = await vitest.globTestSpecifications()
      await vitest.rerunTestSpecifications(specifications)
      Fs.writeFileSync(file, declaration(4242))
      await vitest.rerunTestSpecifications(specifications)
      const records = Fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))

      assert.lengthOf(records, 3)
      assert.deepStrictEqual(records.map((record) => record.before), ["0", "0", "0"])
      assert.strictEqual(records[1].rpcUrl, records[0].rpcUrl)
      assert.deepStrictEqual(records.map((record) => record.chainId), [31337, 31337, 4242])
    } finally {
      await vitest.close()
      delete process.env.DEVNET_FIXTURE_DECLARATION
      delete process.env.DEVNET_FIXTURE_OUT
      Fs.rmSync(directory, { recursive: true, force: true })
    }
  })
})
