/**
 * Loading Foundry and Hardhat artifacts as effects: the loaders of `devnet/artifacts`, failing with a `DevnetError`
 * whose reason is `ArtifactInvalid`.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type { Abi } from "viem"

import { type FoundryRef, type HardhatRef, loadFoundryArtifact, loadHardhatArtifact } from "../artifacts.ts"
import type { Artifact } from "../viem/artifact.ts"
import { ArtifactInvalidError } from "../viem/errors.ts"
import * as DevnetError from "./DevnetError.ts"

const contractOf = (ref: FoundryRef | HardhatRef) => (typeof ref === "string" ? ref : ref.contract)

const failure = (method: string, ref: FoundryRef | HardhatRef) => (cause: unknown) =>
  new DevnetError.DevnetError({
    module: "Artifact",
    method,
    reason: new DevnetError.ArtifactInvalid({
      path: cause instanceof ArtifactInvalidError ? cause.path ?? contractOf(ref) : contractOf(ref),
      contract: contractOf(ref),
      description: cause instanceof ArtifactInvalidError ? cause.issue : String(cause),
      cause
    })
  })

/**
 * Loads a Foundry artifact, typed with `abi` when given (and checked against it).
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const loadFoundry = <const abi extends Abi = Abi>(
  ref: FoundryRef,
  options?: { readonly abi?: abi | undefined }
): Effect.Effect<Artifact<abi>, DevnetError.DevnetError> =>
  Effect.tryPromise({ try: () => loadFoundryArtifact(ref, options), catch: failure("loadFoundry", ref) })

/**
 * Loads a Hardhat artifact, typed with `abi` when given (and checked against it).
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const loadHardhat = <const abi extends Abi = Abi>(
  ref: HardhatRef,
  options?: { readonly abi?: abi | undefined }
): Effect.Effect<Artifact<abi>, DevnetError.DevnetError> =>
  Effect.tryPromise({ try: () => loadHardhatArtifact(ref, options), catch: failure("loadHardhat", ref) })
