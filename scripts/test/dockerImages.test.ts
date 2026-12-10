import * as NodeServices from "@effect/platform-node/NodeServices"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"

import { images } from "../commands/dockerImages.ts"

describe("docker-images", () => {
  it.effect("lists devnet's images and the tests', each pinned by digest", () =>
    Effect.gen(function*() {
      const list = yield* images(process.cwd())
      assert.isAtLeast(list.length, 8)
      const pinned = /^[a-z0-9./_-]+:[\w.-]+@sha256:[0-9a-f]{64}$/
      assert.deepStrictEqual(list.filter((image) => !pinned.test(image)), [])
      assert.strictEqual(new Set(list).size, list.length)
      assert.isTrue(list.some((image) => image.startsWith("ghcr.io/foundry-rs/foundry:")))
      assert.isTrue(list.some((image) => image.startsWith("busybox:")))
    }).pipe(Effect.provide(NodeServices.layer)))
})
