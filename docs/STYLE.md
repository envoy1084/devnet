# Docs style guide

How the devnet docs are organized and written. Follow it for every page under `docs/`, for the package README, and
for TSDoc, which the API reference is generated from.

It draws on the [Diátaxis](https://diataxis.fr/) framework, the
[Google developer documentation style guide](https://developers.google.com/style), the way the Effect and Stripe docs
treat examples, and research on how developers read documentation:

- **They forage.** Developers jump between sections, go straight to code examples, and read only what is relevant to
  the task in front of them. Headings, the first sentence of each section, and code blocks carry the page.
- **They skip theory.** Developers are less willing to read conceptual text, even when it would help them. Keep
  concept pages short and concrete, and link to them from the guides at the point they matter instead of front-loading
  them.
- **Overload costs task success.** Dense pages, confusing organization and repeated detail raise cognitive load and
  lower success. Split complexity into sections that each hold one idea, and link instead of repeating.

## Sections and page types

| Folder                 | Holds                                                       |
| ---------------------- | ----------------------------------------------------------- |
| `docs/README.md`       | The landing page: what devnet is, and where to go next      |
| `docs/getting-started` | Installation, the quickstart tutorial, How devnet works     |
| `docs/concepts`        | One page per idea the guides rely on                        |
| `docs/guides`          | Task pages, grouped in subfolders by goal                   |
| `docs/reference`       | Generated from TSDoc by `pnpm docs:reference`. Never edited |

Every hand-written page is one of three types. The type decides what the page contains.

| Type     | It is for                       | It contains                                               | It never contains         |
| -------- | ------------------------------- | --------------------------------------------------------- | ------------------------- |
| tutorial | Learning, start to finish       | One path to a working result, with output after each step | Choices, long explanation |
| guide    | Getting one task done           | Prerequisites, the steps, options, troubleshooting        | Teaching the basics       |
| concept  | Understanding how a thing works | What it is, why it works this way, trade-offs, a diagram  | Steps, full option lists  |

Tests to tell them apart: could a newcomer follow it without making a decision (tutorial)? Does it assume the basics
and get one result (guide)? Could you read it away from the keyboard (concept)? Would you look it up mid-task and leave
(reference)?

If a guide needs a full list of options or errors, link the reference page instead of copying it.

## Titles and file names

- Sentence case, no ending punctuation: `# Test a dApp with Playwright`.
- Guides are named for the task and start with a verb: "Send user operations", "Fork a live chain", "Cache module
  state". Concepts are nouns: "Isolation and snapshots", "The devnet clock".
- File names are the title in kebab case: `guides/testing/test-a-dapp-with-playwright.md`.
- No YAML frontmatter: GitHub renders it as a table.

## Page anatomy

**Guide:**

1. The title, then one sentence that states the outcome: "This guide runs your Vitest suite against one devnet per
   worker, with every test isolated."
2. `## Prerequisites`: short bullets with links (Node 22.19 or later, anvil 1.10.1, a declaration). Never a callout.
3. The task, in `##` sections in the order you do them. Headings are actions ("Start the devnet in global setup").
   Never number headings.
4. After each runnable example: its output, then one to three one-sentence paragraphs that explain it, one idea each.
5. `## Options` when the main call has options worth knowing here. Link the reference for the rest.
6. `## Troubleshooting`: one `###` per error or symptom the reader can hit, with cause and fix in one to three
   sentences. Name the error by its tag (`PortUnavailable`, `ClockBackwards`).
7. `## Next steps`: two to four links.

**Concept:**

1. The first sentence defines the thing: "A devnet is a set of local chains declared once and started together."
2. A diagram when there is a flow or a structure: a fenced `mermaid` block (`sequenceDiagram` for who calls whom,
   `flowchart LR` for decisions, `stateDiagram-v2` for lifecycles). Six nodes or participants at most; labels of a few
   words.
3. `##` sections, each one idea. A short example where it helps, not a procedure.
4. Link the guides that use the concept, inline: "See [Test with Vitest](../guides/testing/test-with-vitest.md)."
5. Keep it under about 150 lines. Readers skip long concept pages.

**Tutorial** (the quickstart only): `##` sections in order from an empty folder to a working result, output after
every section, no options, no detours.

## Voice

- Write to "you". Use the imperative in steps ("Install devnet"). Present tense, active voice.
- One claim per sentence, mostly under 20 words. Paragraphs of one to three sentences.
- Lead with what the reader wants: the outcome or the rule first, the reason after.
- Define a term in bold the first time it appears on a page, then use exactly that term. See the glossary.
- State facts plainly. "The revert also rewinds the clock" beats "Note that the revert will also rewind the clock".
- Put edge cases right after the rule, as one flat sentence: "A fork without a pinned block is never cached."
- Name things again instead of pointing back. No "above", "below", "the method mentioned earlier", or a vague "this".
- No marketing. Don't write "simply", "just", "easy", "seamless", "powerful", "blazing", "leverage", "utilize",
  "e.g.", "i.e." or "etc.". Write "for example" and "that is".
- No emoji and no "·" separators.

Examples of the voice:

- "Every test runs between a snapshot and a revert, so it starts from the same state."
- "Nothing is mined until you call `flush()`."
- "A chain named `task` is a type error: Vitest's context already has that key."
- "anvil does not check interop identifiers, so the relayer checks them."

## Callouts

GitHub alerts, at most two per page, never two in a row, each starting with a bold sentence that states the rule:

- `> [!NOTE]`: why something works the way it does.
- `> [!TIP]`: a shortcut that saves real time.
- `> [!WARNING]`: a footgun that costs time (a flaky test, a stale cache).
- `> [!CAUTION]`: anything that can leak a secret or touch a real network or real funds.

Prerequisites and anything required to succeed are never callouts.

## Code examples

Readers copy code first and read prose second, so code carries the page.

- Every TypeScript block is complete and type-checks: all imports, realistic values, no `...`. Mark omitted code with a
  comment: `// declare the devnet as in "Declare chains"`. `pnpm docs:snippets docs/guides/testing` checks the blocks of
  the files or folders given (CI checks every page). A block that is deliberately a fragment, such as a signature, is
  fenced as `ts nocheck`; use it rarely.
- Put the file name on the first line of the block as a comment: `// test/vault.test.ts`. Blocks on one page that
  import each other by those names (`import config from "./devnet.ts"`) are checked together.
- Show results with `// =>` comments for values, and an `Output` block (`text`) for console output.
- Show failure as well as success when the failure is the point (a reverted call, a stale cache, a refused user
  operation).
- Import from the package's public entry points (`devnet`, `devnet/effect`, `devnet/viem`, `devnet/vitest`,
  `devnet/playwright`, `devnet/modules/*`, `devnet/assert`, `devnet/artifacts`, `devnet/bundler`, `devnet/docker`).
  Never from `internal`.
- Promise API first. Show the Effect API when the page is about it, or as a short second block named "With Effect".
- Realistic values: checksummed addresses, `parseEther("1")`, `parseUnits("25", 6)` for USDC. Secrets come from the
  environment: `process.env.ETH_RPC`. Never print a real key; anvil's dev keys are fine and say so.
- One example declaration where possible: `defineDevnet({ chains: { l1: ethereum() } })`, growing an `op` chain or
  modules only when the page needs them.
- Shell commands use `pnpm` and are in `sh` blocks without a prompt sign.
- Every statement of behavior is checked against the source and the tests before it is written. When unsure, read the
  code; never guess an option name, a default or an error tag.

## Links

- Relative links between pages: `[Snapshots](../concepts/isolation-and-snapshots.md)`.
- Link an API to its reference entry the first time a page names it:
  `[`createDevnet`](../reference/devnet.md#createdevnet)`.
- Link an example project when one shows the page's task end to end: `[examples/vitest](../../examples/vitest)`.

## Glossary

Use these terms exactly, and only these.

| Term               | Means                                                                       | Not                         |
| ------------------ | --------------------------------------------------------------------------- | --------------------------- |
| **devnet**         | The running set of chains and modules (lowercase in prose)                  | environment, testnet        |
| **declaration**    | The value `defineDevnet` or `Devnet.make` returns: chains, modules, options | config (except the file)    |
| **chain**          | One local node of a devnet, named in the declaration (`l1`, `op`)           | network, node (for the API) |
| **family**         | What kind of chain anvil emulates: `ethereum`, `op`, `tempo`, `monad`, …    | type, flavor                |
| **handle**         | What a started devnet or chain gives you (`devnet`, `devnet.l1`)            | instance, object            |
| **module**         | A setup module (chain state prepared by code) or a process module           | plugin, extension           |
| **setup module**   | A module that prepares chain state once and is cached                       | fixture                     |
| **process module** | A module that runs a process next to the chains (bundler, relayer)          | service, sidecar (alone)    |
| **layer** (cache)  | One setup module's cached state on one chain                                | snapshot (for the cache)    |
| **snapshot**       | A devnet-wide saved state that `revert` returns to                          | checkpoint                  |
| **baseline**       | The snapshot taken when the devnet became ready; `reset` returns to it      | initial state               |
| **isolation**      | Snapshot before, revert after, around each test                             | cleanup, sandbox            |
| **slot**           | One devnet a test runner's worker attaches to                               | instance, pool              |
| **manifest**       | The JSON that describes a running devnet for another process                | descriptor (for users)      |
| **devnet clock**   | Chain time shared by every chain, moved only by `advance` and `warp`        | timer, fake time            |
| **dev bundler**    | devnet's in-process ERC-4337 bundler                                        | mock bundler                |
| **user operation** | An ERC-4337 operation sent to a bundler                                     | user op (in prose), UserOp  |
| **relayer**        | The module that carries cross-chain messages between chains                 | bridge (for the relayer)    |

## Review checklist

1. The page is one type, and its structure matches that type.
2. Sentence-case title; the first sentence states the outcome (guide) or defines the thing (concept).
3. Prerequisites come before the steps and are not a callout.
4. Every TypeScript block has a file comment, imports, realistic values and no `...`, and type-checks.
5. Results follow the code that produces them.
6. At most two callouts, none in a row; a `CAUTION` wherever secrets or real networks are at stake.
7. No banned words, no "above/below", one term per concept (glossary).
8. Options and errors link the reference instead of copying it.
9. Every behavior stated was checked against the source or a test.
10. The page ends with next steps, and states anything specific to a version (anvil 1.10.1, Node 22.19) or marked
    `experimental`.
