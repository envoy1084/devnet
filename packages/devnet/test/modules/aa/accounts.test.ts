import { assert, describe, it, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { concat, parseEther } from "viem"
import { privateKeyToAccount } from "viem/accounts"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Snapshot from "devnet/effect/Snapshot"
import { aa } from "devnet/modules/aa"
import { loadPermissionless } from "devnet/modules/internal/aa/accounts/helpers"

import { anvilServices } from "../../anvil.test-utils.ts"
import { simpleAccount } from "../../effect/bundler/bundler.test-utils.ts"

class Local extends Devnet.make("aa-accounts").add({ l1: Chain.ethereum() }).enable(
  aa({ chains: ["l1"], accounts: ["simple", "simple7702", "kernel@3.3", "safe@1.4.1", "safe7579"] })
) {}

const recipient = "0x00000000000000000000000000000000000000e1" as const
// EntryPoint v0.6's SimpleAccount has no batch execution: it sends one call.
const versions = [["0.6", 1], ["0.7", 2], ["0.8", 2], ["0.9", 2]] as const
let label = 0xc100
const ownerOf = () => privateKeyToAccount(`0x${(label++).toString(16).padStart(64, "0")}`)

const l1Chain = Devnet.chain(Local, "l1")
const isolated = <A, E, R>(body: (l1: Effect.Success<typeof l1Chain>) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* l1Chain
    yield* Effect.acquireRelease(
      Effect.orDie(Snapshot.take(Local)),
      (snapshot) => Effect.orDie(Snapshot.revert(Local, snapshot))
    )
    return yield* body(l1)
  }))

describe("aa accounts", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      for (const [version, calls] of versions) {
        it.effect(`builds the SimpleAccount permissionless builds, which sends on v${version}`, () =>
          isolated((l1) =>
            Effect.gen(function*() {
              const owner = ownerOf()
              const native = yield* l1.aa.accounts.simple({ owner, entryPoint: version })
              const reference = yield* l1.use((client) => simpleAccount(client, version, owner))
              const [nativeArgs, referenceArgs] = yield* l1.use(() =>
                Promise.all([native.getFactoryArgs(), reference.getFactoryArgs()])
              )
              yield* l1.setBalance({ address: native.address, value: parseEther("1") })
              const sent = yield* l1.aa.sendUserOperation({
                account: native,
                calls: [{ to: recipient, value: BigInt(1) }, { to: recipient, value: BigInt(0) }].slice(0, calls)
              })

              assert.strictEqual(native.address, reference.address)
              assert.deepStrictEqual(nativeArgs, referenceArgs)
              assert.isTrue(sent.receipt.success)
            })
          ))
      }

      it.effect("sends a sponsored first operation from each catalogue account", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const accounts = {
              simple7702: yield* l1.aa.accounts.simple7702({ owner: ownerOf() }),
              kernel: yield* l1.aa.accounts.kernel({ owner: ownerOf() }),
              kernel7702: yield* l1.aa.accounts.kernel({ owner: ownerOf(), eip7702: true }),
              safe06: yield* l1.aa.accounts.safe({ owners: [ownerOf()], entryPoint: "0.6" }),
              safe07: yield* l1.aa.accounts.safe({ owners: [ownerOf()] }),
              safe7579: yield* l1.aa.accounts.safe7579({ owners: [ownerOf()] })
            }
            const results = yield* Effect.forEach(Object.entries(accounts), ([name, account]) =>
              Effect.match(
                l1.aa.sendUserOperation({ account, calls: [{ to: recipient, value: BigInt(0) }], sponsor: true }),
                {
                  onSuccess: (sent) => [name, sent.receipt.success] as const,
                  onFailure: (error) => [name, error.message] as const
                }
              ))

            assert.deepStrictEqual(Object.fromEntries(results), {
              simple7702: true,
              kernel: true,
              kernel7702: true,
              safe06: true,
              safe07: true,
              safe7579: true
            })
            const delegated = yield* l1.use((client) => client.getCode({ address: accounts.kernel7702.address }))
            assert.strictEqual(
              delegated,
              concat(["0xef0100", l1.aa.addresses["kernel@0.3.3"]!.toLowerCase() as `0x${string}`])
            )
          })
        ))
    }
  )

  it.effect("fails with PackageMissing when permissionless cannot be loaded", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(loadPermissionless(() => Promise.reject(new Error("Cannot find package"))))

      assert.deepInclude(error.reason, { _tag: "PackageMissing", package: "permissionless" })
    }))
})
