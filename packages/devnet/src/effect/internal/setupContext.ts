/**
 * The context a setup module's `setup` runs with: the Effect one, and the Promise one over it.
 *
 * @since 0.0.1
 */
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Semaphore from "effect/Semaphore"
import { createHash } from "node:crypto"
import {
  type Abi,
  type Address,
  concat,
  encodeDeployData,
  encodeFunctionData,
  getContractAddress,
  type Hex,
  keccak256
} from "viem"

import type { SendParameters } from "../../viem/actions/send.ts"
import { getAbiRegistry } from "../../viem/registry.ts"
import type * as Chain from "../Chain.ts"
import * as ContractRef from "../ContractRef.ts"
import * as DevnetError from "../DevnetError.ts"
import { foundryPath, hardhatPath, parse } from "./artifactFile.ts"
import { makeClock } from "./chainClock.ts"
import { accountOf, create2Factory, create2FactoryCode, deployerOf, moduleFunding, saltOf } from "./deployer.ts"
import { canonicalValue } from "./fingerprint.ts"
import { encode } from "./moduleData.ts"
import type { DeployParams, ModuleContext, SetupChain, SetupContext } from "./setupContextTypes.ts"

/**
 * An input a setup read: a file (by its path relative to the working directory) or a named value, with its hash.
 *
 * @internal
 */
export type RecordedInput =
  | { readonly kind: "file"; readonly path: string; readonly sha256: string }
  | { readonly kind: "value"; readonly name: string; readonly sha256: string }

const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex")

/**
 * The hash of a value as `ctx.input` records it: the SHA-256 of its stored form.
 *
 * @internal
 */
export const valueHash = (value: unknown): string => sha256(JSON.stringify(canonicalValue(encode(value))))

const deployFailed = (module: string, label: string, description: string) =>
  new DevnetError.DevnetError({
    module: "SetupModule",
    method: "deploy",
    reason: new DevnetError.DeployFailed({ label, module, cause: new Error(description) })
  })

const rpc = <A>(handle: Chain.Handle, method: string, params: ReadonlyArray<unknown> = []) =>
  handle.use((client) => client.request({ method: method as never, params: params as never }) as Promise<A>)

const isEmpty = (code: Hex | undefined) => code === undefined || code === "0x"

/**
 * Installs the CREATE2 factory where it is missing (a fork, or anvil without its default deployer), by writing its
 * code: no transaction, no nonce, nothing to fund.
 *
 * @internal
 */
export const ensureCreate2Factory = (handle: Chain.Handle): Effect.Effect<void, DevnetError.DevnetError> =>
  Effect.gen(function*() {
    const code = yield* rpc<Hex>(handle, "eth_getCode", [create2Factory, "latest"])
    if (isEmpty(code)) yield* rpc(handle, "anvil_setCode", [create2Factory, create2FactoryCode])
  })

/**
 * Builds the Effect context of one module on one chain, with what it records for the cache.
 *
 * @internal
 */
export const make = Effect.fnUntraced(function*(params: {
  readonly module: string
  readonly handle: Chain.Handle
  readonly chain: SetupChain
  readonly interval: number | "wall-clock"
  readonly modules: unknown
  /** Installs the CREATE2 factory once per chain, before the first CREATE2 deploy. */
  readonly ensureFactory: Effect.Effect<void, DevnetError.DevnetError>
}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { handle, module } = params
  const cwd = path.resolve(".")
  const deployer = deployerOf(module)
  const recorded = new Map<string, RecordedInput>()
  const locks = new Map<string, Semaphore.Semaphore>()
  const clock = makeClock([{ name: params.chain.name, handle, interval: params.interval }])

  yield* handle.setBalance({ address: deployer.address, value: moduleFunding })

  // Sends from one sender run one at a time, so `Promise.all` in a setup never races a nonce.
  const serialized = <A, E>(sender: Address, effect: Effect.Effect<A, E>) =>
    Effect.suspend(() => {
      const key = sender.toLowerCase()
      let lock = locks.get(key)
      if (lock === undefined) {
        lock = Semaphore.makeUnsafe(1)
        locks.set(key, lock)
      }
      return lock.withPermits(1)(effect)
    })

  const send = (request: SendParameters) => {
    const account = request.account ?? deployer
    const sender = typeof account === "string" ? account : account.address
    return serialized(sender, handle.send({ ...request, account }))
  }

  const codeAt = (address: Address) => rpc<Hex>(handle, "eth_getCode", [address, "latest"])

  const reference = <abi extends Abi, label extends string>(
    label: label,
    abi: abi,
    address: Address,
    code: Hex
  ) =>
    Effect.sync(() => {
      // Registered at once, so a revert later in the same setup already names the contract.
      getAbiRegistry(handle.client).register({ address, abi, label })
      return ContractRef.make({ label, abi, address, chainId: params.chain.chainId, codeHash: keccak256(code) })
    })

  const deploy = <const abi extends Abi, const label extends string>(deployParams: DeployParams<abi, label>) =>
    Effect.gen(function*() {
      const { label } = deployParams
      const { abi, bytecode } = deployParams.artifact ?? { abi: deployParams.abi!, bytecode: deployParams.bytecode! }
      const initCode = encodeDeployData({ abi: abi as Abi, bytecode, args: (deployParams.args ?? []) as never })
      let address: Address
      if (deployParams.salt === "none") {
        address = yield* serialized(
          deployer.address,
          Effect.gen(function*() {
            const nonce = yield* handle.use((client) => client.getTransactionCount({ address: deployer.address }))
            const expected = getContractAddress({ from: deployer.address, nonce: BigInt(nonce) })
            yield* handle.send({ data: initCode, value: deployParams.value, account: deployer })
            return expected
          })
        )
      } else {
        yield* params.ensureFactory
        const salt = deployParams.salt ?? saltOf(module, label)
        address = getContractAddress({ opcode: "CREATE2", from: create2Factory, salt, bytecode: initCode })
        if (!isEmpty(yield* codeAt(address))) {
          return yield* deployFailed(module, label, `${address} already has code: give the deploy another salt`)
        }
        yield* send({ to: create2Factory, data: concat([salt, initCode]), value: deployParams.value })
      }
      const code = yield* codeAt(address)
      if (isEmpty(code)) return yield* deployFailed(module, label, `the deploy left no code at ${address}`)
      return yield* reference(label, abi, address, code)
    }).pipe(Effect.withSpan("SetupModule.deploy", { attributes: { label: deployParams.label } }))

  const record = (input: RecordedInput) =>
    Effect.sync(() => {
      recorded.set(input.kind === "file" ? `file:${input.path}` : `value:${input.name}`, input)
    })

  const readTracked = Effect.fnUntraced(function*(file: string) {
    const absolute = path.resolve(cwd, file)
    const bytes = yield* fs.readFile(absolute).pipe(
      Effect.mapError((cause) =>
        new DevnetError.DevnetError({
          module: "SetupModule",
          method: "readFile",
          reason: new DevnetError.ArtifactInvalid({ path: file, description: "cannot be read", cause })
        })
      )
    )
    yield* record({ kind: "file", path: path.relative(cwd, absolute), sha256: sha256(bytes) })
    return bytes
  })

  const loadArtifact = (file: string, contract: string) =>
    Effect.flatMap(readTracked(file), (bytes) => parse(file, contract, new TextDecoder().decode(bytes)))

  const provide = <A, E>(effect: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>) =>
    effect.pipe(Effect.provideService(FileSystem.FileSystem, fs), Effect.provideService(Path.Path, path))

  const context: SetupContext<unknown> = {
    chain: params.chain,
    client: handle.client,
    accounts: {
      deployer,
      dev: handle.accounts,
      derive: (label) =>
        Effect.as(
          handle.setBalance({ address: accountOf(module, label).address, value: moduleFunding }),
          accountOf(module, label)
        )
    },
    modules: params.modules,
    deploy,
    etch: ({ abi, address, code, label }) =>
      Effect.andThen(rpc(handle, "anvil_setCode", [address, code]), reference(label, abi, address, code)),
    at: ({ abi, address, label }) =>
      Effect.flatMap(codeAt(address), (code) =>
        isEmpty(code)
          ? Effect.fail(deployFailed(module, label, `there is no code at ${address} to adopt`))
          : reference(label, abi, address, code)),
    send,
    write: (contract, functionName, args, options) =>
      send({
        to: contract.address,
        data: encodeFunctionData({ abi: contract.abi as Abi, functionName, args } as never),
        value: options?.value,
        account: options?.account ?? deployer
      }),
    mine: (mineParams) => handle.mine({ blocks: mineParams?.blocks }),
    clock: {
      now: clock.now(),
      advance: (by) => Effect.asVoid(clock.advance(by))
    },
    artifact: {
      foundry: ({ contract, out }) =>
        provide(Effect.flatMap(foundryPath(out ?? "out", contract), (file) => loadArtifact(file, contract))) as never,
      hardhat: ({ artifacts, contract }) =>
        provide(
          Effect.flatMap(hardhatPath(path.resolve(cwd, artifacts ?? "artifacts"), contract), (file) =>
            loadArtifact(path.relative(cwd, file), contract))
        ) as never
    },
    readFile: readTracked,
    input: (name, value) => record({ kind: "value", name, sha256: valueHash(value) })
  }

  return {
    context,
    /** The inputs `setup` read, in a stable order. */
    recorded: (): ReadonlyArray<RecordedInput> =>
      [...recorded.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, input]) => input)
  }
})

/**
 * The Promise context over the Effect one: each method runs its effect with the setup fiber's services, and stops
 * when the setup is interrupted.
 *
 * @internal
 */
export const toPromiseContext = (
  context: SetupContext<unknown>,
  services: Context.Context<never>,
  signal: AbortSignal,
  module: string
): ModuleContext<unknown> => {
  const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromiseWith(services)(effect, { signal })
  return {
    chain: context.chain,
    client: context.client,
    accounts: {
      deployer: context.accounts.deployer,
      dev: context.accounts.dev,
      derive: (label) => run(context.accounts.derive(label))
    },
    modules: context.modules,
    deploy: (params) => run(context.deploy(params)),
    etch: (params) => run(context.etch(params)),
    at: (params) => run(context.at(params)),
    send: (request) => run(context.send(request)),
    write: (contract, functionName, args, options) => run(context.write(contract, functionName, args, options)),
    mine: (params) => run(context.mine(params)),
    clock: { now: () => run(context.clock.now), advance: (by) => run(context.clock.advance(by)) },
    artifact: {
      foundry: (params) => run(context.artifact.foundry(params)),
      hardhat: (params) => run(context.artifact.hardhat(params))
    },
    readFile: (file) => run(context.readFile(file)),
    input: (name, value) => Effect.runSyncWith(services)(context.input(name, value)),
    log: (message) => Effect.runSyncWith(services)(Effect.logInfo(message).pipe(Effect.annotateLogs({ module }))),
    signal
  }
}
