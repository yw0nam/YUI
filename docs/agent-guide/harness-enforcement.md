# YUI — Harness & Enforcement

Mandatory rules have an enforcement point — the gate, not memory, is the source of truth. Rules without one are working style, applied by judgment.

Claude Code hooks under `.claude/` are gitignored, so they gate only a checkout that carries them; CI and the GitHub rulesets are the shared gates.

| Rule | Enforced by |
|---|---|
| No direct commits to `main`; PR + green CI required | GitHub ruleset `main-protection`; locally also by `.claude/hooks/pretool-bash-guard.sh`, which denies `git commit`/`git push` while the command's cwd repo is on `main` |
| Required PR checks | GitHub ruleset `main: required PR checks` requires `web`, `lint`, `rust`, `rust-windows`, `test-guard`, `pr-title`; `python`, `python-lint`, `plugins-rust`, and `vrt` run but are not required |
| New/changed behavior ships a test | `test-guard` CI job (`skip-tests` label bypass; the job reads the PR's labels at run time, so the label takes effect on the next `test-guard` run — re-run the job after labelling) |
| A rule test is never loosened | the `rule-tests` step of the `test-guard` job fails a PR that edits, moves, or deletes a code file carrying a `rule-test:` line (a doc, `*.md`, that only mentions it does not count) (`rule-change` label bypass, read at run time like `skip-tests`); `pnpm gates` runs it too |
| One way per concept: the rules in `scripts/ci/concept-rules.json` hold | `test-guard` job (`scripts/ci/concept-rules.mjs` against the base), `pnpm gates`, and `web` on main (`pnpm rules:check`); `rule-change` label, and `refactor-later` label with a `Refactor later:` PR-body line, bypass it, read at run time |
| `README.md` and `README.ja.md` change together | `readme-pair` CI job and `pnpm gates` (`scripts/ci/readme-pair.sh`; `readme-one-language` label bypass, read at run time like `skip-tests`) |
| Conventional, printable-ASCII PR titles | `pr-title` job in `.github/workflows/pr-title.yml` (checks the conventional type and `subjectPattern ^[\x20-\x7E]+$`, and the body for an AI attribution line; English itself is working practice). It also runs on a title or body edit, so a fixed title clears the check without a new push |
| Rendered surfaces match their committed screenshots in both themes | `vrt` CI job (`pnpm test:vrt`: Vitest browser mode on Linux WebKit; references from the `vrt-update` workflow) |
| Format + lint | `lint` CI job (`pnpm lint`, Biome) |
| No raw `console.*` in `src/` | `lint` CI job (Biome `noConsole`) |
| No committed `.skip` or `.only` in a test | `lint` CI job (Biome `noSkippedTests`, `noFocusedTests`) |
| Runtime import cycles fail `pnpm lint`; cycles that pass only through `import type` are allowed | `lint` CI job (Biome `suspicious/noImportCycles`, default options) |
| `src/` layer order: a layer imports only from the layers to its left (`AGENTS.md` § Engineering principles) | `lint` CI job (Biome `noRestrictedImports` `patterns`, one `overrides` entry per layer in `biome.json`; `*.test.ts`, `*.test.tsx` and `*test-helpers*.ts` are exempt; Biome scopes `noRestrictedImports` per path override, so the nine near-identical entries are the rule's shape, not duplication) |
| The client and plugin architecture maps name existing paths, map files and wiring files, every source file (`.ts`, `.tsx` and `.rs` for the client, `.py` for the plugin) is inside a part of a module, their ids resolve, and their links and flow steps match their exchanges | `web` CI job (`pnpm map:check`, `scripts/ci/architecture-map.mjs`) |
| `createLogger` namespace equals the file name (`docs/reference/logging.md`); namespaces that predate the rule sit in the script's `KNOWN` list | `web` CI job (`pnpm logger:check`, `scripts/ci/logger-namespace.mjs`) |
| No Tauri command takes a file path from the webview: the dialog opens in Rust; the check has no allowlist | `web` CI job (`pnpm commands:check`, `scripts/ci/command-paths.mjs`) |
| A timer function in `src/` is called detached or on `window`/`globalThis`, never as a method of another object: WebKit throws for `deps.setInterval(...)` and fake timers do not | `web` CI job (`pnpm timers:check`, `scripts/ci/detached-timers.mjs`) |
| No inline `<style>` element in a root page (`*.html`): it makes Tauri add a style nonce, and WebKit then ignores the CSP's `style-src 'unsafe-inline'`. No inline `style` attribute in `src/` markup or a root page (`style="`, `setAttribute("style"`): styles go through classes or CSSOM writes (`el.style.setProperty`, `el.style.cssText`, `el.style.<prop>`), so a future nonce cannot silently drop them | `web` CI job (`pnpm style-attrs:check`, `scripts/ci/style-attributes.mjs`) |
| Every app command in `src-tauri/src/commands.rs` is in the app manifest (`COMMANDS` in `src-tauri/build.rs`) and has `allow-<command>` in a `src-tauri/capabilities/` file; a missing one is refused at runtime | `web` CI job (`tests/app-commands.test.ts`) |
| Bare class selectors have one stylesheet owner, subject to the existing allowlist | `web` CI job (`pnpm css:check`) |
| Docs-site links resolve | `web` CI job (`pnpm docs:build`) |
| Rust format + clippy + test | `rust` CI job; on pull requests, `dorny/paths-filter` runs `cargo fmt --check`, `cargo clippy -D warnings`, and `cargo test` when `src-tauri/**`, the root `Cargo.toml` or `Cargo.lock`, a member manifest (`plugins/*/Cargo.toml`), or `.github/workflows/ci.yml` changes, otherwise the job reports green without the heavy steps |
| Windows-only Rust sources compile | `rust-windows` CI job (`cargo check` on a Windows runner, gated by the same `paths-filter` as `rust`) |
| Python command path and briefing producers run on Windows | `web-windows-python` CI job (the Python command path and the briefing producer tests on a Windows runner, with `YUI_PYTHON` unset and then set; gated by `paths-filter` on `skills/yui-daily-briefing/**`, the test files it runs, and `.github/workflows/ci.yml`) |
| Docs are current-state | local hook `.claude/hooks/posttool-edit-guard.sh` blocks a list of change-narrative words written into `*.md` through Write/Edit (it fails open and is not exhaustive); the same hook adds a reminder when `configs/motions.json` changes |
| Every page the docs site builds holds at most 60 words in a paragraph, list item, or table cell and at most 250 words of prose between headings | `web` CI job (`pnpm docs:check`, `scripts/ci/docs-readability.mjs`) |
| Restricted `.env.local` reads | local hooks deny the Read tool on `.env.local` (`.claude/hooks/pretool-read-guard.sh`) and the shell-read command patterns `.claude/hooks/pretool-bash-guard.sh` recognises; both fail open |
| Purchased motions are read-only for the agent | local hooks `.claude/hooks/pretool-write-guard.sh` and `.claude/hooks/pretool-bash-guard.sh`; `YUI_ALLOW_MOTIONS=1` bypasses for human-approved curation; rules in `public/purchased_motions/AGENTS.md` |
| Runtime verification of UI/DOM/runtime change | a maintainer runs the app and adds runtime evidence to the PR |
| Worktree runtime assets and dependencies | local hook `.claude/hooks/worktree-create.sh` runs `scripts/worktree-setup.sh` for worktrees Claude Code creates; a worktree made by hand runs the script by hand. The script links the assets, copies `.env.local`, and runs `pnpm install --frozen-lockfile --prefer-offline` when the worktree has no `node_modules` |
| TDD ordering, UI mock approval, flat-folder rule (judgment), chore-size rule | Working style (no machine gate) |
