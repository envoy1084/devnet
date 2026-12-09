// src/env.d.ts
/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEVNET_L1_RPC_URL: string
  readonly VITE_DEVNET_L1_CHAIN_ID: string
}
