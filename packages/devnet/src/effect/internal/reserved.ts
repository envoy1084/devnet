/** @since 0.0.1 */
export const reservedChainNames = [
  "id",
  "chains",
  "accounts",
  "clock",
  "snapshot",
  "revert",
  "reset",
  "isolate",
  "logs",
  "manifest",
  "describe",
  "stop",
  "dispose",
  "modules",
  "bundler",
  "relayer",
  "clientDefaults",
  "signal",
  "status",
  "restart",
  "isolation",
  "then",
  "catch",
  "finally",
  "constructor",
  "toJSON",
  "toString",
  "valueOf",
  "prototype",
  "__proto__",
  "pipe"
] as const

/** @since 0.0.1 */
export type ReservedChainName = typeof reservedChainNames[number]

/** @since 0.0.1 */
export const reservedModuleNames = [
  "name",
  "client",
  "chain",
  "chainId",
  "family",
  "transport",
  "rpcUrl",
  "wsUrl",
  "contracts",
  "accounts",
  "use",
  "devnet",
  "logs",
  "mine",
  "setBalance",
  "impersonate",
  "dealErc20",
  "send",
  "deploy",
  "label",
  "snapshot",
  "revert",
  "clock",
  "status",
  "statusChanges",
  "restart",
  "hardfork",
  "parent",
  "wallet",
  "safeWallet",
  "then",
  "toJSON",
  "pipe"
] as const

/** @since 0.0.1 */
export type ReservedModuleName = typeof reservedModuleNames[number]

/** @since 0.0.1 */
export const isReservedChainName = (name: string): boolean =>
  (reservedChainNames as ReadonlyArray<string>).includes(name)

/** @since 0.0.1 */
export const isReservedModuleName = (name: string): boolean =>
  (reservedModuleNames as ReadonlyArray<string>).includes(name)
