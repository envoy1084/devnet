import { assert, describe, it } from "@effect/vitest"
import type { FullConfig } from "@playwright/test"
import globalSetup from "devnet/playwright/globalSetup"
import * as Fs from "node:fs"
import * as Path from "node:path"

import { isRefused } from "../promise/promise.test-utils.ts"

const fixture = Path.join(import.meta.dirname, "fixtures", "devnet.ts")
const config = { workers: 1, configFile: undefined } as unknown as FullConfig

interface Descriptor {
  readonly slots: ReadonlyArray<{ readonly manifest: { readonly chains: Record<string, { readonly rpcUrl: string }> } }>
}

const withEnvironment = async <A>(
  variables: Readonly<Record<string, string | undefined>>,
  body: () => Promise<A>
): Promise<A> => {
  const previous = Object.fromEntries(Object.keys(variables).map((key) => [key, process.env[key]]))
  const assign = (values: Readonly<Record<string, string | undefined>>) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
  assign(variables)
  try {
    return await body()
  } finally {
    assign(previous)
  }
}

describe("devnet/playwright/globalSetup", () => {
  it("starts the devnet DEVNET_CONFIG declares, and its teardown stops it", async () => {
    const rpcUrls = await withEnvironment({ DEVNET_CONFIG: fixture, DEVNET_CONFIG_EXPORT: undefined }, async () => {
      const teardown = await globalSetup(config)
      try {
        const file = process.env.DEVNET_PLAYWRIGHT_DESCRIPTOR
        assert.isDefined(file)
        const descriptor = JSON.parse(Fs.readFileSync(file!, "utf8")) as Descriptor
        return descriptor.slots.flatMap((slot) => Object.values(slot.manifest.chains).map((chain) => chain.rpcUrl))
      } finally {
        await teardown()
      }
    })

    assert.lengthOf(rpcUrls, 2)
    assert.isUndefined(process.env.DEVNET_PLAYWRIGHT_DESCRIPTOR)
    for (const url of rpcUrls) assert.isTrue(await isRefused(url))
  })

  it("rejects without DEVNET_CONFIG", async () => {
    const error = await withEnvironment({ DEVNET_CONFIG: undefined }, () => globalSetup(config).then(() => undefined))
      .catch((cause: unknown) => cause)

    assert.include(String(error), "DEVNET_CONFIG is not set")
  })

  it("rejects an export that is not a devnet", async () => {
    const error = await withEnvironment(
      { DEVNET_CONFIG: fixture, DEVNET_CONFIG_EXPORT: "missing" },
      () => globalSetup(config).then(() => undefined)
    ).catch((cause: unknown) => cause)

    assert.include(String(error), `the export "missing" of ${fixture} is not a devnet declaration`)
    assert.isUndefined(process.env.DEVNET_PLAYWRIGHT_DESCRIPTOR)
  })
})
