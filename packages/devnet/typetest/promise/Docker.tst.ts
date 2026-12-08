import type { ContainerHandle, StackHandle } from "devnet/docker"
import type { Container, Stack } from "devnet/effect"
import { describe, expect, it } from "tstyche"

describe("devnet/docker", () => {
  it("types a container's ports as the Effect handle does", () => {
    expect<ContainerHandle<"http">["ports"]>().type.toBe<Container.Handle<"http">["ports"]>()
  })

  it("types a stack's services and their ports", () => {
    type S = Stack.Stack<"shop", { readonly web: Container.Container<"http"> }>
    expect<StackHandle<S>["services"]["web"]["ports"]["http"]["url"]>().type.toBe<string>()
  })
})
