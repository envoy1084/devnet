# devnet documentation

Use devnet to run TypeScript integration tests against local chains. Your application can use the same viem
clients and contract ABIs that it uses in production.

When working in a project that depends on devnet, use the guides and source in the installed package.
The links below are relative to this file. You can also search the package's `src/` directory for an
implementation or look up a public import in the [API reference](../reference/README.md).

## Writing tests with devnet

Use `defineDevnet` to describe the chains and modules your application uses. Import the declaration from the
test runner and from your tests. The runner starts the processes, so importing the declaration has no side effects.

For a standalone script, use `createDevnet` with `await using`. When the scope ends, devnet stops the processes
it started. The examples that use `await using` require Node 24 or later.
