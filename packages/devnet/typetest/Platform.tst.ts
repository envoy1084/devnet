import { Chain, Devnet, Platform } from "devnet/effect"
import type * as DevnetError from "devnet/effect/DevnetError"
import * as Layer from "effect/Layer"
import { describe, expect, it } from "tstyche"

class Local extends Devnet.make("platform").add({ l1: Chain.ethereum() }) {}

describe("Platform.layerFor", () => {
  it("leaves Devnet.layer with no requirements", () => {
    const layer = Devnet.layer(Local).pipe(Layer.provide(Platform.layerFor(Local)))
    expect(layer).type.toBeAssignableTo<Layer.Layer<Devnet.Services<typeof Local>, DevnetError.DevnetError>>()
  })
})
