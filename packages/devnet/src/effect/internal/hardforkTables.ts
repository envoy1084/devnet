/**
 * @since 0.0.1
 */
import type { Table } from "../Hardfork.ts"

// From the hardfork enums anvil 1.10 is built with: alloy-hardforks 0.4.11 (ethereum), alloy-op-hardforks at
// foundry-rs/optimism@502f4baa, BaseUpgrade at foundry-rs/base@8d20ec38, tempo-hardfork 1.16.0 and monad-evm2;
// "mainnet" is the fork each network's main chain runs (2026-12-07). `bogota` is left out: anvil parses it and then
// panics. Tempo's "mainnet" is T14, which activated on Tempo mainnet on 2026-12-08; moving it is a deliberate table
// change with an anvil pin bump, never automatic.

/**
 * The hardforks of anvil 1.10.
 *
 * @internal
 */
export const v1_10: Table = {
  anvil: "1.10",
  families: {
    ethereum: {
      names: [
        "frontier",
        "homestead",
        "dao",
        "tangerine",
        "spuriousdragon",
        "byzantium",
        "constantinople",
        "petersburg",
        "istanbul",
        "muirglacier",
        "berlin",
        "london",
        "arrowglacier",
        "grayglacier",
        "paris",
        "shanghai",
        "cancun",
        "prague",
        "osaka",
        "bpo1",
        "bpo2",
        "bpo3",
        "bpo4",
        "bpo5",
        "amsterdam"
      ],
      mainnet: "bpo2",
      anvilDefault: "bpo1",
      experimental: ["bpo3", "bpo4", "bpo5", "amsterdam"],
      aliases: {
        merge: "paris",
        shapella: "shanghai",
        dencun: "cancun",
        pectra: "prague",
        fusaka: "osaka",
        glamsterdam: "amsterdam"
      }
    },
    optimism: {
      names: [
        "bedrock",
        "regolith",
        "canyon",
        "ecotone",
        "fjord",
        "granite",
        "holocene",
        "isthmus",
        "jovian",
        "karst",
        "lagoon"
      ],
      mainnet: "karst",
      anvilDefault: "jovian",
      experimental: ["lagoon"],
      aliases: {}
    },
    base: {
      names: [
        "bedrock",
        "regolith",
        "canyon",
        "delta",
        "ecotone",
        "fjord",
        "granite",
        "holocene",
        "pectrablobschedule",
        "isthmus",
        "jovian",
        "azul",
        "beryl",
        "cobalt",
        "denim",
        "everest",
        "zenith"
      ],
      mainnet: "denim",
      anvilDefault: "beryl",
      experimental: ["everest", "zenith"],
      aliases: {}
    },
    tempo: {
      names: [
        "genesis",
        "T0",
        "T1",
        "T1A",
        "T1B",
        "T1C",
        "T2",
        "T3",
        "T4",
        "T5",
        "T6",
        "T7",
        "T8",
        "T9",
        "T10",
        "T11",
        "T12",
        "T13",
        "T14",
        "T15"
      ],
      mainnet: "T14",
      anvilDefault: "T14",
      experimental: ["T15"],
      aliases: {}
    },
    monad: {
      names: ["MonadEight", "MonadNine", "MonadTen", "MonadNext"],
      mainnet: "MonadTen",
      anvilDefault: "MonadTen",
      experimental: ["MonadNext"],
      aliases: {}
    }
  }
}
