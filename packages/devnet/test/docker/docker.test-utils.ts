import { NodeServices } from "@effect/platform-node"
import * as Docker from "devnet/effect/Docker"
import * as Layer from "effect/Layer"

/** The Docker service on this machine's Engine, with Node's platform services. */
export const dockerServices = Layer.provideMerge(Docker.layer(), NodeServices.layer)

/** Pinned images the tests use (pre-pulled in CI). */
export const images = {
  alpine: "alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f",
  busybox: "busybox:1.37.0@sha256:a7dbc319b1438115a207e11930dc4bb3e643dcb3ec0bdd694bb36cd8fad289ec"
} as const

/** A label unique to one test, to find (and check the removal of) what it created. */
export const testLabel = () => ({ "devnet.test": `t-${process.pid}-${Math.random().toString(36).slice(2, 10)}` })
