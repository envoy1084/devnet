import { NodeServices } from "@effect/platform-node"
import * as Docker from "devnet/effect/Docker"
import * as Layer from "effect/Layer"

import { testImages } from "./images.ts"

/** The Docker service on this machine's Engine, with Node's platform services. */
export const dockerServices = Layer.provideMerge(Docker.layer(), NodeServices.layer)

/** Pinned images the tests use (pre-pulled in CI). */
export const images = testImages

/** A label unique to one test, to find (and check the removal of) what it created. */
export const testLabel = () => ({ "devnet.test": `t-${process.pid}-${Math.random().toString(36).slice(2, 10)}` })
