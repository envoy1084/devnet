# devnet AI docs

Start with [the getting started guide](src/01_devnet/LLMS.md) or look up an import in the [API reference](reference/README.md).
The npm package includes the full guide index as `AGENTS.md` and `CLAUDE.md`.

## Adding a guide

Edit `src/index.md` for the introduction. Each numbered section under `src/` has an `index.md` with
a title and description. Use a numbered subdirectory for a longer topic, with its own `index.md`.
Link to other pages using relative paths so readers can follow the links offline.

Use `pnpm ai-docgen` to generate the root `LLMS.md` and each section's `LLMS.md`.
The build copies the guides, examples and API reference into the package.

## Writing an example

Add a numbered TypeScript file alongside the section's `index.md`. Start its JSDoc with `@title`
and explain when someone would use the example. Files starting with `0` appear inline. Use `10_`
and above to link to longer examples. Put supporting files under `fixtures/`.

Use a real client and assert on an outcome the application cares about. Explain decisions that a
reader might otherwise undo. See [testing a price](src/01_devnet/01_price-feed.ts) and
[sponsoring an approval](src/06_account-abstraction/01_sponsorship.ts).

## Checking documentation

Run `pnpm format` to format the source with dprint. Run `pnpm docs:reference` after changing API comments.
Then run `pnpm ai-docgen` and `pnpm docs:snippets`. The latter checks the TypeScript files in this workspace
as well as code blocks in the guides. Run the examples against local chains to check the assertions.
