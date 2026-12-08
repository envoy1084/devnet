import { appendFileSync } from "node:fs"

export const holder = "0x00000000000000000000000000000000000016a1"

export const write = (entry: Record<string, unknown>) =>
  appendFileSync(
    process.env.DEVNET_FIXTURE_OUT!,
    JSON.stringify(entry, (_, value) => (typeof value === "bigint" ? value.toString() : value)) + "\n"
  )
