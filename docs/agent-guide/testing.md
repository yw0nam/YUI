# YUI — Writing Tests

Read before writing or changing a test. These rules cover what review judges; lint and CI check the rest.

## What a test is for

A test earns its place by what its failure means: a behaviour a user sees, a contract in `docs/reference/` or `src/contract/`, a config schema in `configs/`, a wire frame, or an exported function's documented result is broken. A test whose failure means none of these is noise and is not written.

Not tested: an implementation constant's value in isolation (a value that is itself a documented contract is a contract), a library's or the platform's behaviour, a call on an internal helper, a call on a collaborator that no caller can observe, and a fact a sibling block already asserts. A collaborator call is observable when it crosses the module's external boundary: OS, network, DOM, audio, or storage I/O; a port passed in through `deps` is one way that boundary is exposed.

The same setup with another input is a row in the sibling's `it.each` table, not a new block. A file's block count is not a measure of coverage.

The purpose and assertion principles apply to TypeScript, Rust (`#[test]` under `src-tauri/`), and Python (`pytest` under `plugins/` and `integrations/`) alike. Each language keeps its own test layout, parameterisation, mocking, and live-service conventions; the Vitest-specific rules below apply only to Vitest.

## Seams

A test is written at a seam: the public interface where a behaviour is observed without reaching inside. The seams of a change are settled before its first test and named in its spec, or in the PR body of a change with no spec. The owner is asked only about a seam whose choice changes the product's core flow or a feature.

- A test observes a return value, state the module exposes, or the state a boundary fake records: the positions a fake window port was moved to, the clips a fake player played, the frames a fake transport sent.
- An ordered output is asserted once per scenario, as one list, not as one call assertion per step.
- A call assertion stays only where the call crosses the module's external boundary (§ What a test is for).
- A composing file (a window entry, a `wire-*` file, a `create*` factory that only wires) is tested by what its window shows or does: the DOM it mounts, the error it shows, the window it opens, the request it sends. That it called a module is not asserted.

## Placement and names

1. A test sits beside the code it pins, and its file name starts with that source file's name: `x.test.ts`, or `x.<behaviour>.test.ts` when the tests of `x.ts` are split by behaviour. A test that pins a feature folder through its public entry takes the folder's feature name (`qc-vrm-section.test.ts`).
2. A test file is named after the code it pins. A fix, an issue, or a PR never names it.
3. Before adding a test, read the existing tests of the same unit. The same setup with another input is a new row in that file's `it.each` table.

## Assertions

4. Call the public entry: the exported function, the `create*` factory, the DOM event. A test of the helper behind it stays green when the entry stops calling the helper.
5. Expected values are literals a reader can work out from the test's own inputs or from a documented value. A value computed by the code under test, or read from a production constant, moves with that code. A number copied from a run does not say why it is right, and it breaks when a constant is tuned. Where no readable literal exists, assert the relation: after against before, left against right, a model 1.2 times as large against the first. A tuned constant leaves such a test green; a lost behaviour fails it.
6. Assert the exact value. `toBeDefined()`, `toBeTruthy()` and a bare `toThrow()` also pass for a wrong value, so `toThrow` names the message or the error class.

## Red before green

7. A new test fails without the change it covers: a bug fix's test fails without the fix. `CONTRIBUTING.md` § What a PR needs says which changes ship a test. Work in vertical slices: one failing test, then the least code that passes it, then the next test. Tests written ahead of the code in a batch test imagined behaviour.
8. A test added to behaviour that already works is shown failing: change the production line its path takes in a throwaway worktree, watch the test fail, restore the line. The PR body names that line.

`bash scripts/red-run.sh <test-commit>` runs the files a `test:` commit adds or changes at that commit, in a throwaway worktree, and prints one line per added case with its kind and the first line of its error: `red` (it failed on an assertion), `harness` (it failed before any assertion: a missing module or import, `ReferenceError`, `TypeError`, a syntax error, a timeout, a whole-file collection failure) or `passes` (it already passes); a title it cannot find in the run's results prints as `unmatched`. It exits 1 when any case passes, is `harness` or is `unmatched`, and 2 on a setup error or a commit that changes only Rust files (it runs vitest and pytest, not `cargo test`); a `passes` case needs rule 8, and a `harness` case shows no red until it reaches its assertion. A commit that changes test files but adds no case title it can name (new assertions inside existing cases) is judged by its files: the script lists their failing cases by the same kinds and exits 1 when none fails on an assertion, or any is `harness`; that commit needs rule 8 too.

## Existing tests

9. An existing test is never deleted, skipped, or loosened to turn a run green. A test file that pins a repo-wide rule carries a `rule-test:` comment line, and the `rule-tests` CI step fails a PR that edits, moves, or deletes it (a doc, `*.md`, that only mentions the marker does not count) unless the PR carries the `rule-change` label. When behaviour changes on purpose, the PR summary lists each changed assertion and its reason. A test that meets § What a test is for may always be written. A PR that touches a test file repairs or folds its blocks while preserving coverage of every distinct behaviour and contract, and deletes a block that pins neither; a failing assertion is never removed in place of fixing the behaviour or revising its contract on purpose. The PR summary lists each deleted block with its reason.

## Mocks and outside services

<!-- concept-owner: test-deps -->
10. A YUI module a test replaces is passed in through a `deps` argument where the code takes one. `vi.mock` covers modules a test cannot pass in: `@tauri-apps/*`, `openai`, browser audio, WebGL, the YUI modules that wrap them (`audio-player`, `stt-vad`, `stage-renderer`, `motion-preview`), and the thin wrappers `logger`, `tauri-env` and `tauri-listen`. A CSS import needs no mock: in unit tests Vitest replaces it with an empty module. The `test-deps` concept rule fails a new `vi.mock` or `vi.doMock` on any other relative path; a file in its baseline is fixed when it is next touched, or the PR carries the `refactor-later` label with a `Refactor later:` line.
11. A `vi.mock` factory of a YUI module is typed against the real module: `vi.mocked(...)` on the imported binding, `vi.fn<typeof import("...").name>(impl)` for a mock built in `vi.hoisted`, or `importOriginal<typeof import("...")>()` for a partial mock.
12. A test that reaches a real service is a `*.live.test.ts` file gated by `YUI_LIVE=1` and the service's key. CI skips it.
13. A mock's default behaviour is given in `vi.fn(impl)` or set in `beforeEach`. The config's `mockReset` runs before each test and erases an implementation or return value set on a mock at module level, including inside `vi.hoisted` and `vi.mock` factories.

## React components

A surface built with React keeps a plain `create*` facade (`createHistoryPage`), and its test calls the facade. The file is `x.test.tsx` and opens with `// @vitest-environment jsdom`; `unit` is the only project that picks `.test.tsx` up.

- Set `IS_REACT_ACT_ENVIRONMENT = true` on `globalThis` at the top of the file. Without it `act()` warns and flushes nothing.
- Query and fire through React Testing Library (`@testing-library/dom` `within`, `@testing-library/react` `fireEvent`). Wrap an action that changes React state, such as a store write or a subscription callback, in `act()`.
- Dispose every root the test created in `afterEach`, inside `act()`, then clear `document.body`. A root left mounted keeps its subscriptions into the next test.
- The facade renders with `flushSync` wherever a caller reads the DOM right after the call (`createHistoryPage`, `refresh()`). A store write or subscription callback renders through React's scheduler, so the test wraps it in `act()`.

## Visual regression

`pnpm test:vrt` runs the `vrt` Vitest project: each `*.vrt.test.ts` mounts one surface at its window size in headless Playwright WebKit and compares a screenshot per theme (`dawn`, `hearth`) with a committed reference. Screenshot cases cover the General tab, speech bubble, Threads window, and the sticker icon family. The same project runs browser behavior and layout assertions without screenshot references.

`pnpm test` runs only the `unit` project. WebKit is not WKWebView, so native dock, drag, and focus stay with the verify bundle.

References are Linux-only: `__screenshots__/<test file>/<name>-webkit-linux.png` beside each test. Fonts and anti-aliasing differ by platform, so a `-darwin.png` made by a local run is gitignored and never committed. A mismatch beyond 1% of pixels fails the `vrt` CI job, which uploads the actual and diff images as the `vrt-attachments` artifact.

To refresh the references, delete the ones to refresh in a commit on the branch, because the workflow rewrites only an image that is missing or differs by more than 1% of pixels. Then run the `Refresh VRT references` workflow from the Actions tab, download its `vrt-references` artifact, run `tar -xzf vrt-references.tgz` at the repo root, review the images, and commit them.

A surface with no reference fails the `vrt` job. Its new image is in that job's `vrt-attachments` artifact as `<name>-reference-webkit-linux.png`; to adopt it, drop `-reference` and place it under `__screenshots__/<test file>/`.
