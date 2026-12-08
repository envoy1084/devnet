import { createDevnet } from "devnet"
import * as Fs from "node:fs"
import * as Path from "node:path"

import Fixture from "../devnet.ts"

// Stands in for `devnet up`: starts the devnet in this process and writes its manifest where the plugin looks.
export const setup = async () => {
  const devnet = await createDevnet(Fixture, { handleSignals: false })
  const manifest = await devnet.manifest()
  const file = Path.join(import.meta.dirname, ".devnet", "manifest.json")
  Fs.mkdirSync(Path.dirname(file), { recursive: true })
  const written = process.env.DEVNET_FIXTURE_MANIFEST === "stale" ? { ...manifest, fingerprint: "stale" } : manifest
  Fs.writeFileSync(file, JSON.stringify(written))
  return async () => {
    Fs.rmSync(file, { force: true })
    await devnet.stop()
  }
}
