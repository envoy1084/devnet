/** @internal */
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

/** @internal */
export type ReservedChainName = typeof reservedChainNames[number]

/** @internal */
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
  "snapshot",
  "revert",
  "clock",
  "status",
  "statusChanges",
  "restart",
  "hardfork",
  "parent",
  "then",
  "toJSON",
  "pipe"
] as const

/** @internal */
export type ReservedModuleName = typeof reservedModuleNames[number]

/** @internal */
export const isReservedChainName = (name: string): boolean =>
  (reservedChainNames as ReadonlyArray<string>).includes(name)

/** @internal */
export const isReservedModuleName = (name: string): boolean =>
  (reservedModuleNames as ReadonlyArray<string>).includes(name)
