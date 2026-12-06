import { assert, describe, it } from "@effect/vitest"

import { enableStripInternal } from "../commands/stripInternal.ts"

describe("enableStripInternal", () => {
  it("turns stripInternal on", () => {
    assert.strictEqual(enableStripInternal("{ \"stripInternal\": false }"), "{ \"stripInternal\": true }")
  })

  it("reports a config without the flag", () => {
    assert.isUndefined(enableStripInternal("{ \"strict\": true }"))
  })
})
