/**
 * @since 0.0.1
 */
import type * as Binary from "../Binary.ts"

// Copied from the GitHub release pages on 2026-12-07: digests from
// https://api.github.com/repos/foundry-rs/foundry/releases/tags/v1.10.1 and
// https://api.github.com/repos/alchemyplatform/rundler/releases/tags/v0.11.0 (checked by downloading the
// darwin-arm64 archives, whose binaries sit at the archive root).

const foundry = (platform: string) =>
  `https://github.com/foundry-rs/foundry/releases/download/v1.10.1/foundry_v1.10.1_${platform}.tar.gz`

/**
 * anvil 1.10.1 from Foundry's release archives, which also contain forge, cast, chisel and solar.
 *
 * @internal
 */
export const anvil: Binary.Download = {
  version: "1.10.1",
  assets: {
    "darwin-arm64": {
      url: foundry("darwin_arm64"),
      sha256: "c9b7a341c64bc707d61b020f22370060640a904c6e84324881b3f9fb434b9f88",
      entry: "anvil"
    },
    "darwin-x64": {
      url: foundry("darwin_amd64"),
      sha256: "5d03bb4789491171a6ad67db8283cc613cbff5710dceb1a973c2fc62a82422b7",
      entry: "anvil"
    },
    "linux-arm64": {
      url: foundry("linux_arm64"),
      sha256: "a040ac0f6ec0953ede57a7a130d46b43f185a5167feb69856e37ef03710b230d",
      entry: "anvil"
    },
    "linux-x64": {
      url: foundry("linux_amd64"),
      sha256: "577ba5548f74748c7e75bd324a98084b8812b1a34001b5c9527c832975ad06bc",
      entry: "anvil"
    }
  }
}

const rundlerAsset = (target: string) =>
  `https://github.com/alchemyplatform/rundler/releases/download/v0.11.0/rundler-v0.11.0-${target}.tar.gz`

/**
 * Rundler 0.11.0 from its release archives.
 *
 * @internal
 */
export const rundler: Binary.Download = {
  version: "0.11.0",
  assets: {
    "darwin-arm64": {
      url: rundlerAsset("aarch64-apple-darwin"),
      sha256: "22a333965ef08eab287442a86409021e638adaca529ea99cadc6739800be688d",
      entry: "rundler"
    },
    "darwin-x64": {
      url: rundlerAsset("x86_64-apple-darwin"),
      sha256: "8f428e07cc944a1c7eef9312c7282fd2ab212fa74299c082f9900ed57d05be3a",
      entry: "rundler"
    },
    "linux-arm64": {
      url: rundlerAsset("aarch64-unknown-linux-gnu"),
      sha256: "3c00812dfc10770d3b7e9ca946e8678927664b65a130a4e47c796380471cfb43",
      entry: "rundler"
    },
    "linux-x64": {
      url: rundlerAsset("x86_64-unknown-linux-gnu"),
      sha256: "b9d9baf7ee145976aab5c392e3e6de16d6aae2e9126a0b20b10a0acab3d75240",
      entry: "rundler"
    }
  }
}
