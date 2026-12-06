import { assert, describe, it } from "@effect/vitest"
import * as Redaction from "devnet/effect/Redaction"
import * as Redacted from "effect/Redacted"

const alchemyKey = "abcdefGHIJ0123456789"

describe("Redaction", () => {
  describe("url", () => {
    it("keeps scheme, host and port only", () => {
      assert.strictEqual(
        Redaction.url(`https://eth-mainnet.g.alchemy.com/v2/${alchemyKey}`),
        "https://eth-mainnet.g.alchemy.com"
      )
      assert.strictEqual(Redaction.url("https://mainnet.infura.io/v3/0123456789abcdef"), "https://mainnet.infura.io")
      assert.strictEqual(Redaction.url("https://user:pass@rpc.example.com:8443/x"), "https://rpc.example.com:8443")
      assert.strictEqual(Redaction.url("https://rpc.example.com/?apikey=k3y0123456789"), "https://rpc.example.com")
      assert.strictEqual(Redaction.url("not a url"), "<redacted url>")
    })

    it("never reads the value of a Redacted input into the result", () => {
      const result = Redaction.url(Redacted.make(`https://user:pw@rpc.example.com/v2/${alchemyKey}?apikey=SECRET42`))

      assert.strictEqual(result, "https://rpc.example.com")
    })
  })

  describe("text", () => {
    it("replaces every secret, the longest first", () => {
      const redaction = Redaction.make(["token", "token-with-suffix"])

      assert.strictEqual(
        Redaction.text(redaction, "a token-with-suffix and a token"),
        "a <redacted> and a <redacted>"
      )
    })

    it("keeps loopback URLs and shortens the others", () => {
      const line = "listening on http://127.0.0.1:58416/rpc, http://localhost:4337/x and http://[::1]:8545/y; "
        + "fork https://rpc.example.com/v2/key?x=1"

      assert.strictEqual(
        Redaction.text(Redaction.empty, line),
        "listening on http://127.0.0.1:58416/rpc, http://localhost:4337/x and http://[::1]:8545/y; "
          + "fork https://rpc.example.com"
      )
    })

    it("shortens a URL whose path holds a secret, and redacts secrets in loopback URLs", () => {
      const redaction = Redaction.make(["s3cr3t-key"])

      assert.strictEqual(
        Redaction.text(
          redaction,
          "fork https://rpc.example.com/v2/s3cr3t-key failed; local http://127.0.0.1:1/s3cr3t-key"
        ),
        "fork https://rpc.example.com failed; local http://127.0.0.1:1/<redacted>"
      )
    })

    it("is data-last when piped", () => {
      assert.strictEqual(Redaction.make(["s3cr3t"]).pipe(Redaction.text("a s3cr3t")), "a <redacted>")
    })
  })

  describe("fromUrl", () => {
    it("collects the URL, credentials, long path segments and long query values", () => {
      const url = `https://alice:hunter22@rpc.example.com/v2/${alchemyKey}?apikey=k3y0123456789&x=1`
      const redaction = Redaction.fromUrl(url)

      assert.includeMembers([...redaction.secrets], [url, "alice", "hunter22", alchemyKey, "k3y0123456789"])
      assert.notInclude([...redaction.secrets], "v2")
      assert.notInclude([...redaction.secrets], "1")
      assert.strictEqual(
        Redaction.text(redaction, `upstream said: bad key ${alchemyKey} for k3y0123456789`),
        "upstream said: bad key <redacted> for <redacted>"
      )
    })

    it("treats an unparsable URL as a secret", () => {
      assert.deepStrictEqual(Redaction.fromUrl("rpc.example.com/v2/KEY").secrets, ["rpc.example.com/v2/KEY"])
    })
  })

  describe("fromHeaders", () => {
    it("collects the long parts of header values, such as a bearer token", () => {
      const redaction = Redaction.fromHeaders({ Authorization: "Bearer t0k3n-0123456789" })

      assert.strictEqual(Redaction.text(redaction, "token t0k3n-0123456789 expired"), "token <redacted> expired")
      assert.notInclude([...redaction.secrets], "Bearer")
    })

    it("collects header values and header lines", () => {
      const redaction = Redaction.fromHeaders({ Authorization: Redacted.make("Bearer t0k3n") })

      assert.strictEqual(
        Redaction.text(redaction, "sent Authorization: Bearer t0k3n, then Bearer t0k3n again"),
        "sent <redacted>, then <redacted> again"
      )
    })
  })

  describe("combine", () => {
    it("keeps the secrets of both, without duplicates", () => {
      const combined = Redaction.combine(Redaction.make(["alpha1", "shared"]), Redaction.make(["shared", "beta22"]))

      assert.deepStrictEqual(combined.secrets, ["alpha1", "beta22", "shared"])
    })
  })

  it("never prints its secrets", () => {
    const redaction = Redaction.make(["hunter22"])

    assert.deepStrictEqual(redaction.toJSON(), { _id: "Redaction", secrets: 1 })
    assert.notInclude(String(redaction), "hunter22")
    assert.notInclude(JSON.stringify(redaction), "hunter22")
    assert.isTrue(Redaction.isRedaction(redaction))
    assert.isFalse(Redaction.isRedaction({ secrets: [] }))
  })
})
