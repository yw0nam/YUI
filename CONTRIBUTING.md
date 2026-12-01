# Contributing to YUI

Thanks for helping build YUI. This is the single contributor guide;
[`AGENTS.md`](AGENTS.md) carries the project orientation and the on-demand
docs index.

## Toolchain

- **pnpm 11** — the version pinned in `packageManager` (`package.json`)
- **Node.js 22** — what CI runs on
- **Rust + the [Tauri v2 toolchain](https://v2.tauri.app/start/prerequisites/)** —
  needed only for `src-tauri/**` changes and for running the app in the Tauri
  shell; `pnpm dev` (browser-only), `pnpm test`, and `pnpm build` need no Rust

## Quick start

```bash
git clone https://github.com/yw0nam/YUI && cd YUI
pnpm install
pnpm tauri dev    # transparent desktop-pet window
```

A coding agent can walk the setup from
[`docs/guide/install.md`](docs/guide/install.md). A default VRM ships in the
repo; the backend agent, TTS, and STT are **separate
repositories** and optional — see
[`docs/guide/connect-a-backend.md`](docs/guide/connect-a-backend.md) and
[`docs/guide/voice.md`](docs/guide/voice.md).

## Workflow

- **Worktree → PR.** All work lands via PR; `main` is protected and requires
  green CI. Work in a worktree, never on `main` directly:

  ```bash
  git worktree add .worktrees/my-topic -b my-topic
  bash scripts/worktree-setup.sh .worktrees/my-topic
  ```

  The setup script links gitignored runtime assets (VRM, motions), copies
  `.env.local` from the main checkout, and installs `node_modules` from the
  lockfile; a missing source is skipped.

- **Tests accompany behavior.** New or changed behavior ships its test in the
  same PR. Write the failing test first (`test:`), then the implementation
  (`feat:`), then refactor if needed (`refactor:`). The `test-guard` CI job
  enforces this and passes changes of 20 or fewer added source lines, so tiny
  fixes go without a test. The `skip-tests` label bypasses the job for
  genuinely test-free changes (docs, config); it takes effect on the next
  `test-guard` run, so re-run the job after labelling.
- **English on the tracker.** Issues, issue comments, and PR titles/bodies are
  written in English (chat in any language). The `pr-title` CI job checks the
  conventional type and that the subject is printable ASCII; English is the
  convention for the rest of the tracker.
- **UI: storyboard → review existing → propose → mock → implement.** Storyboard
  how the user uses the change in the issue, one frame per step of each journey
  it touches ([`design-context.md`](docs/agent-guide/design-context.md)). Read the existing
  `src/ui/` screens plus [`DESIGN.md`](DESIGN.md), the file under
  [`docs/agent-guide/design/`](docs/agent-guide/design/) for each component the change touches,
  and [`PRODUCT.md`](PRODUCT.md) before any UI work; propose the text structure, get
  confirmation, build a
  standalone mock HTML in [`mocks/`](mocks/README.md), then implement.
- **Verify before asking.** Anything observable (UI rendering, DOM state, logs)
  — verify it yourself and attach the proof to the PR's **Runtime evidence**
  section; ask the user only for what genuinely requires them (audio playback,
  physical input feel).

## Architecture map

[`docs/agent-guide/architecture/map.js`](docs/agent-guide/architecture/map.js)
is the map of the client. Open `index.html` beside it from disk to view it.

[`integrations/hermes/platform/yui/docs/map.js`](integrations/hermes/platform/yui/docs/map.js)
is the map of the Hermes push-transport plugin, in the same format. Its parts
are files of the plugin, and every `.py` file under its `src/` but
`__init__.py` is inside the path of some part. The client and the Hermes
gateway are its two outside boxes, and it has no window graph. The viewer
opens it as `index.html?map=integrations/hermes/platform/yui/docs/map.js`:
`?map=` takes the path of a map file from the repo root, and a map opened
that way has no Compare view. A part with a `map` field links to the map at
that path; the client map's push backend links to the plugin map. A change to
the plugin follows the steps below against the plugin map; step 3's
`pnpm map:base` and Compare view cover the client map only.

[`integrations/openclaw/channel/docs/map.js`](integrations/openclaw/channel/docs/map.js)
is the map of the OpenClaw channel plugin, in the same format and under the
same rules as the Hermes plugin's map. Its parts are the files of its `src/`
but the tests. The client and the OpenClaw gateway are its outside boxes, and
the client map's OpenClaw push backend links to it.

- A module is one box of the overview: a named unit of the client with a
  one-line description. Each module of the client sits in one of four groups
  (user I/O, core logic, outside communication, shared state and wiring). The
  user, backend agents, and outside services are boxes outside the groups.
- A part is a folder or file of `src/` or `src-tauri/src` that belongs to one
  module. Every `.ts`, `.tsx` and `.rs` source file is inside the path of some part.
  A part's `role` is one short sentence of what it owns, and `map:check` caps it at 200 characters.
- An exchange names what crosses between two parts as the code spells it, its
  kind (call, callback, Tauri event, Tauri command, HTTP, WebSocket frame,
  stdio message, localStorage, cross-window bridge, user action), the
  transport it belongs to (shared, request, push), and the wiring file that
  connects the two ends. Its `carries` is capped at 200 characters.
- A link is a main path between two modules, drawn as a labelled line. The
  viewer lists every exchange of a module when the module is selected.
- A flow is a numbered sequence of steps between modules, each step naming
  the exchanges behind it.
- The window graph lists the windows and the channels each sends to another.
  A channel's `carries` is capped at 200 characters.

Both map files are written one record per line, each record's fields compact on
its own line. `pnpm map:check` fails a file in another form, and `pnpm map:fmt`
writes it.

Every change is presented on the map before its code is written. A change
inside one part is presented as that, in one line, and skips steps 2 to 4. A
change that adds or removes a module, a part, or an exchange, or changes what
crosses an exchange, follows all four.

1. Read the map and name the module and part the change goes into and the
   modules and parts it touches.
2. Present each exchange the change adds, changes, or removes, with the state
   of those modules and exchanges before and after, and agree it in the
   issue's **Architecture map** section. The form is free: a table, a list, a
   before and after sketch, or the viewer.
3. Edit `map.js` in the worktree, run `pnpm map:fmt`, then `pnpm map:base`, and
   open the viewer's **Compare with main** view to confirm the difference is the
   agreed one.
4. Ship the `map.js` change in the same PR as the code. A PR whose code
   changes a module, a part, or an exchange is complete only when `map.js`
   states the shipped result.

`pnpm map:check` fails when:

- a part's path, a part's map file, or an exchange's wiring file does not
  exist;
- a source file is inside no part's path, or a folder sits beside the folders
  of other parts and belongs to none. Source files are `.ts`, `.tsx` and `.rs`
  files for the client map and `.py` files for the plugin map. A new part inside a
  folder one part already claims therefore needs every sibling folder to be a
  part too; otherwise the new file joins the claiming part;
- a part, a link, an exchange, or a flow step names a missing id, or an id is
  used twice;
- a link has no exchange in its direction, or a flow step cites an exchange
  outside its two modules or of the other transport;
- a map file is not written one record per line, which `pnpm map:fmt` writes.

CI runs it in the `web` job.

## Code rules

- **Comments: minimal, present-tense only.** One line, only what the code
  cannot say itself — no decision history, spec citations, or issue numbers. A
  numeric constant's comment may name the measurement it came from.
- **One way per concept.** The rules live in `scripts/ci/concept-rules.json`, checked by `pnpm rules:check`.
- **Docs: current-state only.** Write what the system *is*, declaratively,
  matching the code — no change narrative, no PR/issue numbers as prose, no
  dated changelogs, no future/unbuilt work. Every page the docs site builds
  meets one readability rule: at most 60 words in a paragraph, list item, or
  table cell, and at most 250 words of prose between headings, which
  `pnpm docs:check` enforces.

## Breaking changes

YUI is under active development, and its contracts change quickly. Config keys
under `configs/`, stored settings, the contract in `docs/reference/`, and each
transport's behaviour can change in any release, with no deprecation period.

A PR that drops or replaces one of them deletes the old path outright: no
compat layer, fallback, warning, or migration. The PR:

- marks its title with `!` (`feat!:`, `fix!:`) and carries the `breaking`
  label, which lists it under **Breaking changes** in the release notes;
- names in its body what was removed and what replaces it;
- updates the doc in `docs/reference/` that describes the path, in the same PR.

Internal modules, names, and file layout change freely.

## Client anti-patterns

- **No brain in the client.** The client fires candidate events, chooses
  which character receives each one and in what order, tells the backend what
  topic to address, and renders whatever text arrives. It never writes speech
  text. Whether a character that received a turn speaks is the backend's
  decision.
- **No inline control tags.** Emotion and motion travel only as
  `generate_express` tool-call arguments — never as inline tokens in speech
  text.
- **No hardcoding.** Endpoints, models, VRM paths, and motion sets live in
  `configs/`.
- **No unverified assumptions.** Check the docs and the running behavior
  first; record what you had to decide in the docs before implementing.
- **No transport-private feature copy.** A feature lives in the shared
  consumer; a transport's wiring only maps its own frames or stream events onto
  it.

## Review checklist

A review checks every diff against the rules above and against these traps:

- **Value completeness.** A diff that adds an emotion or motion id, an event
  name, a status, or a type constant reaches every consumer of that value:
  the dispatcher, the renderer, the config loaders, and
  `src/contract/types.ts`. A value one switch, allowlist, or fallback does not
  handle is a blocker.
- **Backend output is untrusted.** `generate_express` arguments, speech text,
  and STT results reach the renderer and TTS only after a shape and
  vocabulary check. An unknown emotion or motion id takes a defined fallback.
- **Races.** Async, poll, and teardown code is checked at the entry and the
  exit of every state: a poll that fires after disarm, a waiter that never
  settles, a thread that emits after release.
- **One source for the contract.** Consumers compile against
  `src/contract/types.ts`. `configs/motions.json` and
  `docs/guide/motions.md` change together.
- **The architecture map states today.** `pnpm map:check` checks paths and
  shape, not whether a sentence is still true: grep
  `docs/agent-guide/architecture/map.js` for every file, symbol and page name
  the diff moved, renamed or removed.

## Finding your way

Why is the code the way it is? Start with `git blame <file>`; when blame lands
on a move or refactor commit, find where the token first appeared:

```bash
git log -S'<token>' --reverse
```

## Reporting issues

Open an issue with the matching template: **bug**, **feature / task**, or
**spike** (`.github/ISSUE_TEMPLATE/`).

## Taking an issue

Issues labelled
[`help wanted`](https://github.com/yw0nam/YUI/labels/help%20wanted) are open
to contributors. Ideas for automation and for the character's desktop behavior
start in [Ideas](https://github.com/yw0nam/YUI/discussions/categories/ideas);
an accepted idea becomes a `help wanted` issue.

1. Comment `/take` on an open, unassigned issue. The `Take` workflow assigns
   the issue to you. GitHub lets only maintainers edit assignees and labels by
   hand, so the comment is the way to claim one.
2. On an issue labelled `ready-for-agent`, `/take` also removes that label,
   which is the one coding agents pick their work from.
3. Open the PR within 14 days. A maintainer unassigns an issue that has no PR
   after 14 days, and anyone can take it again.

## Plugins

To build a plugin for your own use, read [Write a plugin](docs/guide/write-a-plugin.md).

To list a plugin for other users, or to add an official one to the repository, read [Contribute a plugin](docs/guide/contribute-a-plugin.md).

## Commits & PRs

- Conventional commits: `feat:`, `fix:`, `docs:`, `style:`, `refactor:`,
  `perf:`, `test:`, `build:`, `ci:`, `chore:`, `revert:`. The PR title is the
  squash-merge subject and must be conventional-commit format in one of those
  types; the `pr-title` CI job enforces it.
- Fill the [PR template](.github/PULL_REQUEST_TEMPLATE.md) — Summary (with the
  why-this-value line for every new constant, threshold, or special-cased
  status), related issues, Runtime evidence, Merge danger, and the
  verification checklist.

## Before you open a PR

Run the same checks CI does from the repo root:

```bash
pnpm gates                        # every app check CI runs, one line per gate with its exit code
(cd <project> && uv run pytest)   # each Python project under plugins/ or integrations/ the PR touches
```

`scripts/ci/gates.sh` lists the gates; a failed gate's line names its log. It runs one at a time per machine: a second run prints a `wait` line and starts when the first ends.
`uv run pytest` is needed only for the Python projects the PR touches;
`docs/agent-guide/plugins.md` lists the full per-project check.

## License of contributions

By submitting a contribution, you license it to the project under the
[PolyForm Noncommercial License 1.0.0](LICENSE) and grant YoungWoo Nam the right
to relicense it, including under commercial terms.

## Going deeper

- [`AGENTS.md`](AGENTS.md) — project orientation (architecture, core principle,
  doc index)
- [`docs/guide/installation.md`](docs/guide/installation.md) — install
- [`docs/guide/connect-a-backend.md`](docs/guide/connect-a-backend.md) — full
  backend wiring
- [`PRODUCT.md`](PRODUCT.md) / [`DESIGN.md`](DESIGN.md) — product register +
  design system
