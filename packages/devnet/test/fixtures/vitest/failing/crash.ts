// A declaration whose module starts a process that crashes before it is ready, like a bundler that fails to boot.
import { Chain, Devnet, Module, Readiness, Sidecar } from "devnet/effect"
import { Effect } from "effect"

const crash = Module.define<Module.Contribution>()({
  name: "crash",
  start: () =>
    Effect.andThen(
      Sidecar.Sidecar.use((service) =>
        service.run({
          name: "crasher",
          command: {
            binary: process.execPath,
            args: () => [
              "-e",
              "console.error('FastifyError: logger options only accepts a configuration object'); process.exit(1)"
            ]
          },
          ports: { rpc: "discover" },
          endpoints: (ports, host) => ({ rpc: `http://${host}:${ports["rpc"]}` }),
          readiness: Readiness.http({ endpoint: "rpc", path: "/health" })
        })
      ),
      Effect.succeed({})
    )
})

export default class Crash extends Devnet.make("vitest-crash").add({ l1: Chain.ethereum() }).enable(
  crash({ chains: ["l1"] })
) {}
