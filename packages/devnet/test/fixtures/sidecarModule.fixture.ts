// A real process module for the runtime tests: it runs the RPC server fixture as a sidecar and contributes a
// chain field, an isolation participant that counts snapshots, its logs and a manifest entry, and can attach.
import * as DevnetError from "devnet/effect/DevnetError"
import * as Module from "devnet/effect/Module"
import * as Readiness from "devnet/effect/Readiness"
import * as Sidecar from "devnet/effect/Sidecar"
import * as Effect from "effect/Effect"
import * as Ref from "effect/Ref"

import { fixture } from "../processes.test-utils.ts"

export interface SidecarContribution extends Module.Contribution {
  readonly effect: { readonly sidecar: SidecarField }
  readonly promise: { readonly sidecar: SidecarPromiseField }
}

export interface SidecarPromiseField {
  readonly url: string
  readonly snapshots: () => Promise<number>
}

export interface SidecarField {
  readonly url: string
  /** How many snapshots the module's participant has taken. */
  readonly snapshots: Effect.Effect<number>
}

const spec: Sidecar.Spec = {
  name: "sidecar",
  command: { binary: globalThis.process.execPath, args: () => [fixture("rpcServer")] },
  ports: { rpc: "discover" },
  endpoints: (ports, host) => ({ rpc: `http://${host}:${ports["rpc"]}` }),
  readiness: Readiness.http({ endpoint: "rpc", path: "/health" })
}

export const sidecar = Module.define<SidecarContribution>()({
  name: "sidecar",
  identifier: "test/sidecar",
  start: Effect.fnUntraced(function*(context: Module.StartContext, options: { readonly fail?: boolean | undefined }) {
    if (options.fail === true) {
      return yield* new DevnetError.DevnetError({
        module: "Module",
        method: "start",
        reason: new DevnetError.ModuleFailed({ module: "sidecar", phase: "Start", cause: "asked to fail" })
      })
    }
    const handle = yield* Sidecar.Sidecar.use((service) => service.run(spec))
    const snapshots = yield* Ref.make(0)
    const url = handle.endpoints["rpc"]!
    return {
      chain: () => ({ sidecar: { url, snapshots: Ref.get(snapshots) } }),
      promise: (_chain: string, run: Module.Runner) => ({ sidecar: { url, snapshots: () => run(Ref.get(snapshots)) } }),
      participants: [{
        identifier: `module/${context.chains.join(",")}/sidecar`,
        kind: "module",
        chains: context.chains,
        snapshot: Ref.updateAndGet(snapshots, (count) => count + 1),
        revert: () => Effect.void
      }],
      logs: handle.logs.lines,
      manifest: () => ({ url })
    } satisfies Module.Instance
  }),
  attach: (_context, _options, entries) =>
    Effect.succeed({
      chain: (chain: string) => ({ sidecar: { url: String(entries[chain]?.["url"]), snapshots: Effect.succeed(0) } }),
      promise: (chain: string) => ({
        sidecar: { url: String(entries[chain]?.["url"]), snapshots: () => Promise.resolve(0) }
      })
    })
})
