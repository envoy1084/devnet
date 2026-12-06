import { Source } from "devnet/effect"
import { describe, expect, it } from "tstyche"

describe("Source", () => {
  it("fork needs a URL and takes a block or a transaction, not both", () => {
    expect(Source.fork).type.toBeCallableWith({ url: "http://x", blockNumber: BigInt(1) })
    expect(Source.fork).type.toBeCallableWith({ url: ["http://a", "http://b"] })
    expect(Source.fork).type.not.toBeCallableWith({ url: [] })
    expect(Source.fork).type.not.toBeCallableWith({ blockNumber: BigInt(1) })
    expect(Source.fork).type.not.toBeCallableWith({
      url: "http://x",
      blockNumber: BigInt(1),
      transactionHash: "0x01"
    })
  })
})
