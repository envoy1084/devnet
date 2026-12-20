// A declaration that reads its input by a URL next to it. Vite's client transform, which jsdom tests get, rewrites
// such URLs into served ones (`http://localhost:3000/…`) unless the plugin keeps them.
import { Chain, Devnet } from "devnet/effect"
import { readFileSync } from "node:fs"

const { chainId } = JSON.parse(readFileSync(new URL("./inputs.json", import.meta.url), "utf8")) as {
  readonly chainId: number
}

export default class Jsdom extends Devnet.make("vitest-jsdom").add({ l1: Chain.ethereum({ chainId }) }) {}
