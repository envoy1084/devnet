/**
 * The Tempo verbs of a Tempo chain's Promise handle.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type * as Chain from "../effect/Chain.ts"
import * as Tempo from "../effect/Tempo.ts"
import { toAsyncDisposable } from "./internal/disposable.ts"
import { type FacadeState, run } from "./internal/runtime.ts"
import type { TempoHandle } from "./types.ts"

/**
 * `devnet.<chain>.tempo`, over the Effect handle's `tempo` verbs.
 *
 * @internal
 */
export const tempoHandle = (state: FacadeState, chain: Chain.Handle): TempoHandle => {
  const verbs = Tempo.verbs(chain as Tempo.TempoChain)
  const method = (name: string) => `${chain.name}.tempo.${name}`
  return {
    fundFeeToken: (parameters, options) => run(state, method("fundFeeToken"), verbs.fundFeeToken(parameters), options),
    setFeeTokenBalance: (parameters, options) =>
      run(state, method("setFeeTokenBalance"), verbs.setFeeTokenBalance(parameters), options),
    setFeeToken: (parameters, options) => run(state, method("setFeeToken"), verbs.setFeeToken(parameters), options),
    setValidatorFeeToken: (parameters, options) =>
      run(state, method("setValidatorFeeToken"), verbs.setValidatorFeeToken(parameters), options),
    setFeeAmmLiquidity: (parameters, options) =>
      run(state, method("setFeeAmmLiquidity"), verbs.setFeeAmmLiquidity(parameters), options),
    createToken: (parameters, options) => run(state, method("createToken"), verbs.createToken(parameters), options),
    getFinalization: (parameters, options) =>
      run(state, method("getFinalization"), verbs.getFinalization(parameters), options),
    classifyTransaction: (parameters, options) =>
      run(state, method("classifyTransaction"), verbs.classifyTransaction(parameters), options),
    consensusIdentity: (options) => run(state, method("consensusIdentity"), verbs.consensusIdentity, options),
    rotateConsensusIdentity: (options) =>
      run(state, method("rotateConsensusIdentity"), verbs.rotateConsensusIdentity, options),
    feePayer: (options) => run(state, method("feePayer"), verbs.feePayer, options),
    withFeePayer: (account, options) =>
      toAsyncDisposable(state, method("withFeePayer"), verbs.withFeePayer(account), options)
  }
}
