import { Container, Stack } from "devnet/effect"
import { describe, expect, it } from "tstyche"

const web = Container.make({ name: "web", image: "busybox:1.37.0", ports: { http: 8080 } })
const db = Container.postgres()

const stack = Stack.make("shop", { services: { web, db }, dependsOn: { web: { db: "healthy" } } })

describe("Stack", () => {
  it("types each service's ports on the handle", () => {
    type Handle = Stack.Handle<typeof stack>
    expect<Handle["services"]["web"]["ports"]["http"]["url"]>().type.toBe<string>()
    expect<Handle["services"]["db"]["ports"]["postgres"]["port"]>().type.toBe<number>()
  })

  it("rejects an unknown service or a dependency on itself", () => {
    expect(Stack.make).type.not.toBeCallableWith("shop", {
      services: { web, db },
      dependsOn: { web: { dbb: "healthy" } }
    })
    expect(Stack.make).type.not.toBeCallableWith("shop", {
      services: { web, db },
      dependsOn: { web: { web: "started" } }
    })
  })

  it("gives env the services' aliases and port names", () => {
    type Context = Stack.EnvContext<{ readonly web: typeof web; readonly db: typeof db }>
    expect<Context["services"]["web"]["alias"]>().type.toBe<"web">()
    expect<Context["services"]["web"]["ports"]>().type.toBe<Readonly<Record<"http", string>>>()
  })
})
