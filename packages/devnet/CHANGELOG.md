# devnet

## 0.0.1

### Patch Changes

- [`94d7f05`](https://github.com/envoy1084/devnet/commit/94d7f0588c439527d32375e9c8e2e8856ee0ecaf) Thanks [@envoy1084](https://github.com/envoy1084)! - A chain that listens on several `server.host` addresses without a fixed port now serves all of them on one port. anvil gave each address a port of its own, so a container reaching the chain through the bridge gateway was refused.

- [`7bb40bb`](https://github.com/envoy1084/devnet/commit/7bb40bb5f767318d62e34c4cb5c2ffe1fc115ab0) Thanks [@envoy1084](https://github.com/envoy1084)! - Requires `effect` and `@effect/platform-node` 4.2.1 or later.

- [`fefe026`](https://github.com/envoy1084/devnet/commit/fefe0269517010a7eb8712de5504e82bf3c66cb2) Thanks [@envoy1084](https://github.com/envoy1084)! - Initial release.
