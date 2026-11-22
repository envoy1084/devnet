# devnet

Local blockchain environments for [viem](https://viem.sh), built on [Effect](https://effect.website):
chains, account abstraction and Tempo for testing onchain code.

| Package                       | Description                                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------------------------- |
| [`devnet`](./packages/devnet) | Chains, account-abstraction infrastructure and Tempo with viem clients; Promise and Effect APIs |

## Quick start

```sh
pnpm add -D devnet effect @effect/platform-node viem
```

See the [package README](./packages/devnet/README.md) for usage.

## Development

Requires Node 26 (see `.node-version`) and pnpm 12. Tests run against a real anvil 1.10.0:

```sh
pnpm install
pnpm install-anvil   # downloads the pinned anvil into .devnet/bin and verifies its sha256
```

| Command                       | What it does                                                                  |
| ----------------------------- | ----------------------------------------------------------------------------- |
| `pnpm lint` / `pnpm lint-fix` | oxlint (Effect, type-aware and landmines rules) and dprint                    |
| `pnpm check`                  | type-check with the Effect language service (`tsc` patched by `@effect/tsgo`) |
| `pnpm test --run`             | Vitest with `@effect/vitest`                                                  |
| `pnpm doctest --run`          | run the `import.meta.vitest` examples in TSDoc                                |
| `pnpm test-types`             | type tests with tstyche                                                       |
| `pnpm codegen`                | regenerate `// @barrel` sections                                              |
| `pnpm build`                  | unbundled `tsc -b` plus Babel pure-call annotations                           |
| `pnpm check-dist-types`       | type-check the built declarations as a consumer                               |
| `pnpm pack-check`             | pack, then publint, attw, a consumer install, type-check and import           |
| `pnpm knip`                   | unused files, exports and dependencies                                        |

Tool configuration lives in `.config/`. See [CONTRIBUTING.md](./CONTRIBUTING.md) for the workflow.

## License

[Apache-2.0](./LICENSE)
