import { Container } from "devnet/effect"
import type { Effect } from "effect"
import { describe, expect, it } from "tstyche"

const web = Container.make({
  name: "web",
  image: "busybox:1.37.0",
  ports: { http: 8080, admin: 9090 },
  readiness: Container.all(Container.http("http"), Container.rpc("admin"))
})

describe("Container", () => {
  it("carries its port names to the handle", () => {
    expect(web).type.toBe<Container.Container<"http" | "admin">>()
    type Handle = Effect.Success<ReturnType<typeof Container.run<"http" | "admin">>>
    expect<Handle["ports"]["http"]["url"]>().type.toBe<string>()
    expect<Handle["internal"]>().type.toBe<Readonly<Record<"http" | "admin", string>>>()
  })

  it("rejects readiness on a port the container does not declare", () => {
    expect(Container.make).type.not.toBeCallableWith({
      name: "web",
      image: "busybox:1.37.0",
      ports: { http: 8080 },
      readiness: Container.http("htp")
    })
  })

  it("accepts strategies that read no port on any container", () => {
    expect(Container.make).type.toBeCallableWith({
      name: "job",
      image: "busybox:1.37.0",
      readiness: Container.completed
    })
  })
})
