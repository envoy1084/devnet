/**
 * The patches devnet applies to `@pimlico/alto` 0.0.21 as Alto loads, so it runs against anvil: data only.
 *
 * **License**
 *
 * The hunks are derived from `@pimlico/alto` 0.0.21 (GPL-3.0-or-later, https://github.com/pimlicolabs/alto) and
 * from fixes published for it by the Namera and bluechip projects, and are licensed GPL-3.0-or-later; see
 * `THIRD_PARTY_NOTICES.md`. The rest of devnet is Apache-2.0. Alto itself is installed by the user, never shipped.
 *
 * Generated from the installed package's files; each file's sha256 before and after pins the exact text.
 *
 * @since 0.0.1
 */

/**
 * What a hunk changes, so a test or a log can name it.
 */
type PatchId = "safe-mode-anvil" | "chain-time" | "full-reset" | "bind-localhost"

/**
 * One file's hunks: each `find` occurs exactly once in the text so far and becomes `replace`.
 */
interface FilePatch {
  /** Relative to the package root. */
  readonly file: string
  readonly before: string
  readonly after: string
  readonly hunks: ReadonlyArray<{ readonly patch: PatchId; readonly find: string; readonly replace: string }>
}

/**
 * The version these patches are pinned to.
 *
 * @internal
 */
export const altoVersion = "0.0.21"

/**
 * Every patched file, in the order hunks apply.
 *
 * @internal
 */
export const altoPatches: ReadonlyArray<FilePatch> = [
  {
    "file": "esm/rpc/validation/BundlerCollectorTracerV06.js",
    "before": "47e16b237d1da68387a04cbc72f8104709a1324c6e51898a8ba194e5241584ac",
    "after": "0c378ef3f3fbf81130858722fbd5fa8555430c94df0bac59586ebc7f92fd7f2a",
    "hunks": [
      {
        "patch": "safe-mode-anvil",
        "find":
          "                return;\n            }\n            this.calls.push({\n                type: frame.getError() === null ? \"RETURN\" : \"REVERT\",\n                gasUsed: frame.getGasUsed(),\n                data: toHex(frame.getOutput()).slice(0, 4000)\n            });",
        "replace":
          "                return;\n            }\n            this.calls.push({\n                type: frame.getError() == null ? \"RETURN\" : \"REVERT\",\n                gasUsed: frame.getGasUsed(),\n                data: toHex(frame.getOutput()).slice(0, 4000)\n            });"
      }
    ]
  },
  {
    "file": "esm/rpc/validation/BundlerCollectorTracerV07.js",
    "before": "fb67a95949f4df6337139e760205716c1b94f54b1dfccd49d542d02c67c4558e",
    "after": "2dbd27bbc7f7a14aa7762dd03d8f1411f7f44c667e117d694ebfd08fdf8464d3",
    "hunks": [
      {
        "patch": "safe-mode-anvil",
        "find":
          "        stopCollectingTopic: \"bb47ee3e183a558b1a2ff0874b079f3fc5478b7454eacf2bfc5af2ff5878f972\",\n        stopCollecting: false,\n        topLevelCallCounter: 0,\n        fault(log, _db) {\n            this.debug.push(JSON.stringify({\n                type: \"fault\",",
        "replace":
          "        stopCollectingTopic: \"bb47ee3e183a558b1a2ff0874b079f3fc5478b7454eacf2bfc5af2ff5878f972\",\n        stopCollecting: false,\n        topLevelCallCounter: 0,\n        tracerErrors: [],\n        fault(log, _db) {\n            this.debug.push(JSON.stringify({\n                type: \"fault\","
      },
      {
        "patch": "safe-mode-anvil",
        "find":
          "                keccak: this.keccak,\n                logs: this.logs,\n                calls: this.calls,\n                debug: this.debug // for internal debugging.\n            };\n        },\n        enter(frame) {",
        "replace":
          "                keccak: this.keccak,\n                logs: this.logs,\n                calls: this.calls,\n                debug: this.debug, // for internal debugging.\n                tracerErrors: this.tracerErrors\n            };\n        },\n        enter(frame) {"
      },
      {
        "patch": "safe-mode-anvil",
        "find":
          "                return;\n            }\n            this.calls.push({\n                type: frame.getError() === null ? \"RETURN\" : \"REVERT\",\n                gasUsed: frame.getGasUsed(),\n                data: toHex(frame.getOutput()).slice(0, 4000)\n            });",
        "replace":
          "                return;\n            }\n            this.calls.push({\n                type: frame.getError() == null ? \"RETURN\" : \"REVERT\",\n                gasUsed: frame.getGasUsed(),\n                data: toHex(frame.getOutput()).slice(0, 4000)\n            });"
      },
      {
        "patch": "safe-mode-anvil",
        "find":
          "        },\n        // biome-ignore lint/suspicious/noExplicitAny: it's a generic type\n        step(log, db) {\n            if (log.getDepth() < 3) {\n                return;\n            }",
        "replace":
          "        },\n        // biome-ignore lint/suspicious/noExplicitAny: it's a generic type\n        step(log, db) {\n            try {\n                this.collect(log, db);\n            }\n            catch (e) {\n                this.tracerErrors.push(`${log.op.toString()} at depth ${log.getDepth()}: ${e}`);\n            }\n        },\n        // biome-ignore lint/suspicious/noExplicitAny: it's a generic type\n        collect(log, db) {\n            if (log.getDepth() < 3) {\n                return;\n            }"
      },
      {
        "patch": "safe-mode-anvil",
        "find":
          "                    // from opcode\n                    const ofs = Number.parseInt(log.stack.peek(0).toString());\n                    const len = Number.parseInt(log.stack.peek(1).toString());\n                    const data = toHex(log.memory.slice(ofs, ofs + len)).slice(0, 4000);\n                    // this.debug.push(opcode + ' ' + data)\n                    this.calls.push({\n                        type: opcode,",
        "replace":
          "                    // from opcode\n                    const ofs = Number.parseInt(log.stack.peek(0).toString());\n                    const len = Number.parseInt(log.stack.peek(1).toString());\n                    const data = len === 0 ? \"0x\" : toHex(log.memory.slice(ofs, ofs + len)).slice(0, 4000);\n                    // this.debug.push(opcode + ' ' + data)\n                    this.calls.push({\n                        type: opcode,"
      },
      {
        "patch": "safe-mode-anvil",
        "find":
          "                const addrHex = toHex(address);\n                const addressInt = Number.parseInt(addrHex);\n                // this.debug.push(`isPrecompiled address=${addrHex} addressInt=${addressInt}`)\n                return addressInt > 0 && addressInt < 10;\n            };\n            // [OP-041]\n            if (opcode.match(/^(EXT.*|CALL|CALLCODE|DELEGATECALL|STATICCALL)$/) != null) {",
        "replace":
          "                const addrHex = toHex(address);\n                const addressInt = Number.parseInt(addrHex);\n                // this.debug.push(`isPrecompiled address=${addrHex} addressInt=${addressInt}`)\n                // Namera patch: ERC-7562 OP-062 allows the core precompiles 0x01-0x11 and the P-256 precompile\n                // (RIP-7212 / EIP-7951) at 0x100 on chains that have it; upstream allowed 0x01-0x09 only.\n                return (addressInt > 0 && addressInt <= 0x11) || addressInt === 0x100;\n            };\n            // [OP-041]\n            if (opcode.match(/^(EXT.*|CALL|CALLCODE|DELEGATECALL|STATICCALL)$/) != null) {"
      },
      {
        "patch": "safe-mode-anvil",
        "find":
          "                    // eslint-disable-next-line @typescript-eslint/restrict-plus-operands\n                    topics.push(`0x${log.stack.peek(2 + i).toString(16)}`);\n                }\n                const data = toHex(log.memory.slice(ofs, ofs + len));\n                this.logs.push({\n                    topics,\n                    data",
        "replace":
          "                    // eslint-disable-next-line @typescript-eslint/restrict-plus-operands\n                    topics.push(`0x${log.stack.peek(2 + i).toString(16)}`);\n                }\n                const data = len === 0 ? \"0x\" : toHex(log.memory.slice(ofs, ofs + len));\n                this.logs.push({\n                    topics,\n                    data"
      }
    ]
  },
  {
    "file": "esm/rpc/validation/SafeValidator.js",
    "before": "e9f3575ff7041d0448ab17753f75e15ae15a4c0638199edc481bf0170b7c76a4",
    "after": "4ceab2d6b9fd551a979f5325e1323ed10725485f99628dffed12feeb26fe06c4",
    "hunks": [
      {
        "patch": "safe-mode-anvil",
        "find":
          "import { CodeHashGetterAbi, CodeHashGetterBytecode, ERC7769Errors, EntryPointV06Abi, RpcError, pimlicoSimulationsAbi } from \"../../types/index.js\";\nimport { getAddressFromInitCodeOrPaymasterAndData, getAuthorizationStateOverrides, getEntryPointSimulationsAddress, getViemEntryPointVersion, jsonStringifyWithBigint, toPackedUserOp } from \"../../utils/index.js\";\nimport { decodeErrorResult, encodeDeployData, encodeFunctionData, zeroAddress } from \"viem\";\nimport { bundlerCollectorTracer } from \"./BundlerCollectorTracerV07.js\";\nimport { tracerResultParserV06 } from \"./TracerResultParserV06.js\";\nimport { tracerResultParserV07 } from \"./TracerResultParserV07.js\";",
        "replace":
          "import { CodeHashGetterAbi, CodeHashGetterBytecode, ERC7769Errors, EntryPointV06Abi, EntryPointV07Abi, RpcError, pimlicoSimulationsAbi } from \"../../types/index.js\";\nimport { getAddressFromInitCodeOrPaymasterAndData, getAuthorizationStateOverrides, getEntryPointSimulationsAddress, getViemEntryPointVersion, jsonStringifyWithBigint, toPackedUserOp } from \"../../utils/index.js\";\nimport { decodeErrorResult, decodeFunctionResult, encodeDeployData, encodeFunctionData, zeroAddress } from \"viem\";\nimport { bundlerCollectorTracer } from \"./BundlerCollectorTracerV07.js\";\nimport { tracerResultParserV06 } from \"./TracerResultParserV06.js\";\nimport { tracerResultParserV07 } from \"./TracerResultParserV07.js\";"
      },
      {
        "patch": "safe-mode-anvil",
        "find":
          "            stateOverrides\n        });\n        this.logger.info(`tracerResult: ${jsonStringifyWithBigint(tracerResult)}`);\n        const lastResult = tracerResult.calls.slice(-1)[0];\n        if (lastResult.type !== \"REVERT\") {\n            throw new Error(\"Invalid response. simulateCall must revert\");\n        }\n        const resultData = lastResult.data;\n        // Decode the validation result from the revert data\n        const { errorName, args } = decodeErrorResult({\n            abi: pimlicoSimulationsAbi,\n            data: resultData\n        });\n        if (errorName !== \"ValidationResult\") {\n            let errorCode = ERC7769Errors.SimulateValidation;\n            const errorMessage = errorName || \"Unknown validation error\";\n            if (errorMessage.includes(\"AA24\")) {\n                errorCode = ERC7769Errors.InvalidSignature;\n            }",
        "replace":
          "            stateOverrides\n        });\n        this.logger.info(`tracerResult: ${jsonStringifyWithBigint(tracerResult)}`);\n        // Namera patch: a tracer exception reverts the traced frame on anvil, so the result cannot be trusted.\n        if (tracerResult.tracerErrors?.length > 0) {\n            throw new Error(`bundlerCollectorTracer threw: ${tracerResult.tracerErrors.slice(0, 3).join(\"; \")}`);\n        }\n        const lastResult = tracerResult.calls.slice(-1)[0];\n        if (lastResult.type !== \"REVERT\") {\n            throw new Error(\"Invalid response. simulateCall must revert\");\n        }\n        const resultData = lastResult.data;\n        // Decode the validation result from the revert data\n        // Namera patch (pimlicolabs/alto#810): PimlicoSimulations validates through EntryPoint.delegateAndRevert, so\n        // the last frame is the EntryPoint reverting with DelegateAndRevert(success, data). On success `data` is the\n        // ValidationResult; otherwise it is the failed validation's revert data (FailedOp, FailedOpWithRevert).\n        const delegateAndRevert = decodeDelegateAndRevert(resultData);\n        if (!delegateAndRevert.success) {\n            let errorCode = ERC7769Errors.SimulateValidation;\n            const errorMessage = decodeValidationRevertReason(delegateAndRevert.data);\n            if (errorMessage.includes(\"AA24\")) {\n                errorCode = ERC7769Errors.InvalidSignature;\n            }"
      },
      {
        "patch": "safe-mode-anvil",
        "find":
          "            }\n            throw new RpcError(errorMessage, errorCode);\n        }\n        const validationResult = args[0];\n        const mergedValidation = this.mergeValidationDataValues(validationResult.returnInfo.accountValidationData, validationResult.returnInfo.paymasterValidationData);\n        const res = {\n            returnInfo: {",
        "replace":
          "            }\n            throw new RpcError(errorMessage, errorCode);\n        }\n        const validationResult = decodeFunctionResult({\n            abi: pimlicoSimulationsAbi,\n            functionName: \"simulateValidation\",\n            data: delegateAndRevert.data\n        });\n        const mergedValidation = this.mergeValidationDataValues(validationResult.returnInfo.accountValidationData, validationResult.returnInfo.paymasterValidationData);\n        const res = {\n            returnInfo: {"
      },
      {
        "patch": "safe-mode-anvil",
        "find": "    }\n}\n//# sourceMappingURL=SafeValidator.js.map",
        "replace":
          "    }\n}\n//# sourceMappingURL=SafeValidator.js.map\nfunction decodeDelegateAndRevert(data) {\n    try {\n        const decoded = decodeErrorResult({ abi: EntryPointV07Abi, data });\n        if (decoded.errorName === \"DelegateAndRevert\") {\n            const [success, returnData] = decoded.args;\n            return { success, data: returnData };\n        }\n    }\n    catch {\n        // not an EntryPoint error, reported below\n    }\n    throw new RpcError(`Unexpected simulateValidation revert data: ${data}`, ERC7769Errors.SimulateValidation);\n}\nfunction decodeValidationRevertReason(data) {\n    try {\n        const decoded = decodeErrorResult({ abi: EntryPointV07Abi, data });\n        if (decoded.errorName === \"FailedOp\" || decoded.errorName === \"FailedOpWithRevert\") {\n            return decoded.args[1];\n        }\n        return decoded.errorName;\n    }\n    catch {\n        return data;\n    }\n}"
      },
      {
        "patch": "chain-time",
        "find": "        const now = Date.now() / 1000;",
        "replace": "        const now = await globalThis.__devnetAlto.now(this.config.publicClient);"
      },
      {
        "patch": "chain-time",
        "find": "        const now = Math.floor(Date.now() / 1000);",
        "replace": "        const now = Math.floor(await globalThis.__devnetAlto.now(this.config.publicClient));"
      }
    ]
  },
  {
    "file": "esm/rpc/validation/UnsafeValidator.js",
    "before": "9ac0b0dc1f83133ed9628074b18129bb5a644786ddadbf0542e15996a4b42cdf",
    "after": "88fa02bc30b7f5271533a2b649450c9adae9b8d4745c3dc3b347f0f73849aed0",
    "hunks": [
      {
        "patch": "chain-time",
        "find": "        const now = Date.now() / 1000;",
        "replace": "        const now = await globalThis.__devnetAlto.now(this.config.publicClient);"
      },
      {
        "patch": "chain-time",
        "find": "        const now = Math.floor(Date.now() / 1000);",
        "replace": "        const now = Math.floor(await globalThis.__devnetAlto.now(this.config.publicClient));"
      }
    ]
  },
  {
    "file": "esm/utils/entryPointOverrides.js",
    "before": "9af259c3739c772f1f135b7fa6ef6d7ca943c546c32c2a506b8c22a102980267",
    "after": "f47da9b1da12f85c9699fe29b209a7d7de91b6fd07b35171edbf667ad042e253",
    "hunks": [
      {
        "patch": "chain-time",
        "find": "    const timestampValue = toHex(Math.floor(Date.now() / 1000), { size: 32 });",
        "replace":
          "    const timestampValue = toHex(Math.floor(globalThis.__devnetAlto?.lastNow() ?? Date.now() / 1000), { size: 32 });"
      }
    ]
  },
  {
    "file": "esm/receiptCache/createMemoryReceiptCache.js",
    "before": "a630919aa26764ec30264935a97fdda6560d86692c8c9ce978ec0091c21e9030",
    "after": "dca9ec3bb917f3524b617941bc2c91dc1a620f3e30cbe39f40a91615ac756d52",
    "hunks": [
      {
        "patch": "full-reset",
        "find": "    return {\n        get: async (userOpHash) => {",
        "replace":
          "    return {\n        clear: async () => {\n            cache.clear();\n        },\n        get: async (userOpHash) => {"
      }
    ]
  },
  {
    "file": "esm/rpc/methods/debug_bundler_clearState.js",
    "before": "04c659f5293f1c67077a7b9905ad0ba054b6ec25130041103b4fdd6ea5701ce8",
    "after": "8d326ce2fb70d66e45234d8e04855067ef392a75c90647aa0c8c6731cf1c90ba",
    "hunks": [
      {
        "patch": "full-reset",
        "find":
          "    handler: ({ rpcHandler }) => {\n        rpcHandler.ensureDebugEndpointsAreEnabled(\"debug_bundler_clearState\");\n        rpcHandler.mempool.clear();\n        rpcHandler.reputationManager.clearEntityCount();\n        return \"ok\";",
        "replace":
          "    handler: async ({ rpcHandler }) => {\n        rpcHandler.ensureDebugEndpointsAreEnabled(\"debug_bundler_clearState\");\n        rpcHandler.mempool.clear();\n        rpcHandler.reputationManager.clearEntityCount();\n        if (globalThis.__devnetAlto?.fullReset === true) {\n            // devnet: the chain reverted, so nothing Alto submitted or saw since is real any more.\n            for (const bundle of Array.from(rpcHandler.bundleManager.pendingBundles.values())) {\n                await rpcHandler.bundleManager.freeSubmittedBundle(bundle);\n            }\n            for (const entryPoint of rpcHandler.config.entrypoints) {\n                await rpcHandler.mempool.store.clearAllProcessing(entryPoint);\n            }\n            rpcHandler.bundleManager.cachedLatestBlock = undefined;\n            // Alto's block watcher only reports blocks above the highest it saw, so after the chain went back it would\n            // never confirm a bundle again and keep its executors busy: the next bundle starts a new watcher.\n            rpcHandler.executorManager.stopWatchingBlocks();\n            await rpcHandler.bundleManager.receiptCache.clear?.();\n        }\n        return \"ok\";"
      }
    ]
  },
  {
    "file": "esm/rpc/server.js",
    "before": "ab88a74ffbb24f19fe46a360f0602fa69e64f25df57f732be0a533ac57768fcb",
    "after": "9fa792cf8eee4a6d3484a5f03d3e96d26cbf5af5aaab717e9e4c3f9665fde900",
    "hunks": [
      {
        "patch": "bind-localhost",
        "find": "this.fastify.listen({ port: this.config.port, host: \"0.0.0.0\" });",
        "replace":
          "this.fastify.listen({ port: this.config.port, host: globalThis.__devnetAlto?.host ?? \"0.0.0.0\" }).then(() => {\n            globalThis.__devnetAlto?.listening(this.fastify.server.address().port);\n        });"
      }
    ]
  }
]
