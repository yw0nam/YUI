# Contributing to YUI

Thanks for helping build YUI. This guide is what a contribution needs, for
people and for the coding agents they work with. [`AGENTS.md`](AGENTS.md)
holds the project orientation and the index of deeper docs.

## Toolchain

- **pnpm 11**, the version pinned in `packageManager` (`package.json`)
- **Node.js 22**, what CI runs on
- **Rust and the [Tauri v2 toolchain](https://v2.tauri.app/start/prerequisites/)**,
  needed only for `src-tauri/**` changes and for running the app in the Tauri
  shell; `pnpm dev` (browser only), `pnpm test` and `pnpm build` need no Rust

## Quick start

```bash
git clone https://github.com/yw0nam/YUI && cd YUI
pnpm install
pnpm tauri dev    # transparent desktop-pet window
```

A coding agent can walk through the setup from
[`docs/guide/install.md`](docs/guide/install.md). A default VRM ships in the
repo; the backend agent, TTS and STT are separate and optional: see
[`docs/guide/connect-a-backend.md`](docs/guide/connect-a-backend.md) and
[`docs/guide/voice.md`](docs/guide/voice.md).

## What to send

- **A fix** (a bug, a typo, a doc correction): open the PR directly.
- **A feature, or any user-visible change**: start it in
  [Ideas](https://github.com/yw0nam/YUI/discussions/categories/ideas); once it
  is agreed there, a maintainer opens the issue you build from. Issues labelled
  [`help wanted`](https://github.com/yw0nam/YUI/labels/help%20wanted) are
  already agreed and open to contributors. For a UI change, the issue says how
  it should look; a sketch helps.

To claim an issue, comment `/take` on it: the `Take` workflow assigns it to
you (on a `ready-for-agent` issue it also removes that label). Open the PR
within 14 days; after that a maintainer may unassign it so anyone can take it.

## What a PR needs

- **One purpose.** A fix and a refactor are two PRs.
- **A conventional English title**: `feat:`, `fix:`, `docs:`, `style:`,
  `refactor:`, `perf:`, `test:`, `build:`, `ci:`, `chore:` or `revert:`. The
  title becomes the squash-merge subject, and the `pr-title` CI job checks it,
  along with a body free of AI attribution lines (`Co-Authored-By`,
  `Generated with`).
  Issues, comments and PR bodies are in English too; Discussions can be in any language.
- **A test for changed behaviour.** The `test-guard` CI job asks for one when a
  PR adds more than 20 source lines. [`docs/agent-guide/testing.md`](docs/agent-guide/testing.md)
  says what a good test looks like here.
- **Green CI.** Locally, `pnpm test`, `pnpm lint` and `pnpm typecheck:test`
  catch most failures; `pnpm gates` runs the same app checks as CI, except the
  screenshot tests (`pnpm test:vrt`) and the Windows, plugin and OpenClaw
  channel jobs. A Python
  project under `integrations/` that the PR touches adds its own
  `uv run pytest`.
- **"Allow edits by maintainers"** left on.

## What maintainers finish

Some CI checks need a maintainer: a label (`skip-tests`, `refactor-later`
with its `Refactor later:` line in the body, `rule-change`, `breaking`), the architecture map (`pnpm map:check`), refreshed screenshot
references (`vrt`), and runtime evidence from the running app. When your PR
trips one of them, say so in the PR and leave it: a maintainer pushes the rest
to your branch before the merge.

## Code rules

- **Comments:** one line, present tense, only what the code cannot say, with
  no issue numbers or decision history. A numeric constant's comment may name
  the measurement it came from.
- **One way per concept:** the rules live in `scripts/ci/concept-rules.json`,
  checked by `pnpm rules:check`.
- **Docs describe what the system is**, matching the code, with no change
  history or future plans. Every page the docs site builds keeps a paragraph,
  list item or table cell to 60 words and the prose between headings to 250
  words, which `pnpm docs:check` enforces.

## Breaking changes

YUI is under active development, and its contracts change quickly. Config keys
under `configs/`, stored settings, the contract in `docs/reference/`, and each
transport's behaviour can change in any release, with no deprecation period.

A PR that drops or replaces one of them deletes the old path outright: no
compat layer, fallback, warning or migration. The PR:

- marks its title with `!` (`feat!:`, `fix!:`); a maintainer adds the
  `breaking` label, which lists it under **Breaking changes** in the release
  notes;
- names in its body what was removed and what replaces it;
- updates the doc in `docs/reference/` that describes the path, in the same PR.

Internal modules, names and file layout change freely.

## Client anti-patterns

- **The backend owns the words.** The client fires candidate events, chooses
  which character receives each one and in what order, tells the backend what
  topic to address, and renders whatever text arrives. Whether a character
  that received a turn speaks is the backend's decision.
- **Emotion, motion, and supported voice direction travel as `generate_express` tool-call arguments**,
  never as tokens inside speech text.
- **Default endpoints, VRM paths, and motion sets live in `configs/`.** Chat provider presets live in `src/settings/backend/chat-provider-presets.ts`.
- **Check before assuming.** Read the docs and the running behaviour first,
  and record what you had to decide in the docs before implementing.
- **A feature lives in the shared consumer.** A transport's wiring only maps
  its own frames or stream events onto it.
- **One owner per shared rule.** When several features act on the same state
  (her face, the motion she plays, whether she is free to perform, whether a
  proactive source may fire), the rules about that state live in the module
  that owns it, behind its interface: who may write it, when a write is
  released or reverted, what must hold before acting. A feature asks that
  owner. State that one feature alone acts on keeps its rules inside that
  feature. The same guard, timer, revert, or check written at a second caller is
  **shotgun surgery**: the next behaviour change has to find and edit every
  copy, and copies that drift apart become bugs. Move the existing copy into
  the owner as the first commit of the change that would add the second one;
  the move is part of that change's purpose, not a second PR.

## Reporting issues

Report a bug from the **bug** template. The **feature / task** and **spike**
templates (`.github/ISSUE_TEMPLATE/`) are for agreed work; a feature idea goes
to [Ideas](https://github.com/yw0nam/YUI/discussions/categories/ideas) first.

## Plugins

To build a plugin for your own use, read [Write a plugin](docs/guide/write-a-plugin.md).
To list a plugin for other users, or to add an official one to the repository,
read [Contribute a plugin](docs/guide/contribute-a-plugin.md).

## Voice providers

To add a TTS provider, read [Add a TTS provider](docs/guide/add-a-tts-provider.md).

## Finding your way

To add a motion, read [Add a motion](docs/guide/add-a-motion.md).

Why is the code the way it is? Start with `git blame <file>`; when blame lands
on a move or refactor commit, find where the token first appeared with
`git log -S'<token>' --reverse`.

## License of contributions

By submitting a contribution, you license it to the project under the
[PolyForm Noncommercial License 1.0.0](LICENSE) and grant YoungWoo Nam the right
to relicense it, including under commercial terms.

## Going deeper

- [`AGENTS.md`](AGENTS.md): project orientation (architecture, core principle,
  doc index)
- [`docs/guide/installation.md`](docs/guide/installation.md): install
- [`docs/guide/connect-a-backend.md`](docs/guide/connect-a-backend.md): full
  backend wiring
- [`PRODUCT.md`](PRODUCT.md) / [`DESIGN.md`](DESIGN.md): product register and
  design system
