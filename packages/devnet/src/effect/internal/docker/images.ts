/**
 * The images devnet runs, pinned by tag and digest. CI pre-pulls every one of them.
 *
 * @since 0.0.1
 */

/**
 * Foundry, for anvil in a container.
 *
 * @internal
 */
export const foundry =
  "ghcr.io/foundry-rs/foundry:v1.10.1@sha256:477ed6a2574fcec250633915433201994a92dc7476697cda02adf684d9b42092"

/**
 * The real Tempo node. Its dev mode runs chain id 1337 at hardfork T15, with no flag to pin another.
 *
 * @internal
 */
export const tempoNode =
  "ghcr.io/tempoxyz/tempo:1.19.1@sha256:654696aef93f71ed849fc7d562b3420fd2741b109b5ef09661ab39e9d6bf4ef9"

/**
 * Arbitrum Nitro, run as `nitro-devnode` does (`--dev`): chain id 412346.
 *
 * @internal
 */
export const nitroNode =
  "offchainlabs/nitro-node:v3.7.1-926f1ab@sha256:3e9eebb75b0592ff2ccd7b570b779989e522a20f4994bf7e7f750835573a9841"

/**
 * Rundler, the ERC-4337 bundler; its entrypoint is `/usr/local/bin/rundler`.
 *
 * @internal
 */
export const rundler =
  "alchemyplatform/rundler:v0.11.0@sha256:ffdc5fca2d5566152af6fe96f88c50a4cf22ce88852bb626c591d3e8ea426178"
