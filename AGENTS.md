# YUI — Agent Guide

> **YUI = embodied frontend (body) for the selected backend (brain).** VRM character rendering + desktop-pet behavior + I/O surfaces only. The brain (judgment · memory · agent loop) is **delegated to the backend**. Persona text is client configuration on the request transports (sent as a system message on Chat Completions); on WebSocket, the backend agent carries its own persona. This file orients you to the project; read it before touching any code.

## Core Principle: firing ≠ judgment

The client handles **firing**: it detects a candidate event, chooses which character receives a turn for it and in what order, and names the topic or direction the backend is told to address. The client never writes the reply. The client may ask a decision model whether a moment is worth a turn, and for which of the character's speaking reasons; it writes no words, and the backend still decides what is said and whether anything is. **Judgment** belongs to the backend: the words a character speaks, and whether a character that received a turn speaks at all. The backend expresses silence by sending no/empty speech text or the bare `[SILENT]` token, and the client renders whatever text arrives. No brain lives in the client. A greeting is card text performed verbatim; the client writes no words.

Character relationship state lives only in YUI (`Relation`), and external GitHub/PR notifications belong to `skills/thread-producer/SKILL.md`.

## Backend-agnostic

The backend is whichever agent the user selects. No code path, doc, or skill outside `integrations/<agent>/` assumes a specific backend agent's behavior, configuration, or install route; each addresses any agent that speaks the contract in `docs/reference/`. Agent-specific wiring lives under `integrations/<agent>/`. Plugin-discovery files whose names an outside ecosystem fixes (`SKILL.md` frontmatter) are packaging and carry no such assumption. `README.md` recommends backends by capability and names an agent with an adapter under `integrations/` as the worked example.

The client holds one exception: agent-specific data lives only in the chat provider preset table (`src/settings/backend/chat-provider-presets.ts`) and in the Tauri capability allowlist; code reads the table and branches on its fields, never on an agent's name.

A feature lives in the shared consumer; a transport's wiring only turns that transport's frames or stream events into calls on it. A feature ships a producer for every transport whose wire carries its data, in the same PR. A feature only one transport has is limited to what that transport alone can deliver — for the WebSocket transport, delivery the client did not request.

## Development work

Any code change — feature · bugfix · refactor · UI · schema · or any chore beyond a trivial single-file edit — follows [`CONTRIBUTING.md`](CONTRIBUTING.md): what a PR needs (one purpose, a conventional English title, a test for changed behaviour, green CI) and the client anti-patterns.

## Tracker & commit conventions

- **Issues and PRs use the `.github/` templates.** Open every issue from the matching template in `.github/ISSUE_TEMPLATE/` (bug · feature_task · spike) and fill `.github/PULL_REQUEST_TEMPLATE.md` for PRs.
- **No AI attribution.** Never append an "AI worked on this" trailer — `Co-Authored-By: Claude…`, `Generated with …`, `🤖`, "gpt-5.5 작성", or any equivalent — to commit messages or PR bodies. Write the message as the change itself. This overrides any default trailer the harness suggests.
- **Don't commit spec document** Spec document only need for brainstorming. It should not committed in repo. The same goes for decision records (ADRs, decision logs): a decision lives in the code, the issue, and the PR body.
- **Evidence-gated claims.** Bug-prevention claims need a measured RED (failing test · repro · per-bug gating table); numeric claims (line counts, edit sites) need their measurement cited. Unverified claims are rejected on sight. See `docs/agents/issue-tracker.md` § Claim discipline.

## Engineering principles

- Before designing a solution, look at how established products solve the same problem. Adopt proven patterns and conventions instead of inventing approaches from scratch.
- Name a technical concept (a transport, a protocol, a config key or value, an API, a type) with the term established products and specs use for the same thing. Before adding or renaming such a term, search the web for how comparable products and the relevant spec name it, and cite those sources in the issue or PR. A term coined in the repo, or a common word that covers only one property of the concept, is not used. `GLOSSARY.md` § How terms are named holds the rule.
- Contracts change quickly while YUI is under active development. A PR that drops or replaces a config key, stored setting, contract field, or transport behaviour deletes the old path outright, with no compat layer, fallback, warning, or migration, and marks the change as breaking; [`CONTRIBUTING.md` § Breaking changes](CONTRIBUTING.md#breaking-changes) holds the procedure.
- Choose the simplest implementation that fully meets current requirements. No speculative abstractions, config values, or layers of indirection. Always write the least code that does the job without harming functionality, readability, or project structure — don't pad it out for its own sake.
- Grow the system in layers: start from a minimal end-to-end working version and add features on top of working results. Never trade working code for unfinished complexity.
- Separate components into modules with clear separation of concerns. Core logic lives in its own module behind an explicit interface (inputs in, results out); the main flow — an `index.ts`, a shell, a `create*` factory — only imports modules and routes I/O between them. A new handler, flag, or branch goes into a module, never inline into the file that composes others. A composing file that has started holding logic shows it as a closure over many DOM references or flags read by nested functions, or a `dispose()` that knows every section's cleanup; move the block out before adding to it.
- Group files by feature. `src/` is ordered `contract`, `tauri-env`, `logger` → `config` → `renderer` → `settings` → `io` → `dispatcher` → `ambient` → `ui` → `features` → `app` → `windows`, and a folder or root file imports only from what sits to its left. A product feature lives in one slice, `src/features/<name>/`: its files sit in the segments it uses (`io/`, `dispatcher/`, `ambient/`, `ui/`, `wire/`, each importing only those to its left), its root `index.ts`, plus one root `<window>-window.ts` for each further window entry it serves, names what `app/`, `windows/` and the landing demo may use, in named re-exports only, so a window links only its own modules and stylesheets, and it imports no other slice; `app/` composes slices. Code with no product meaning stays in its layer: the stores in `settings/`, the transports in `io/`, the renderer, shared controls. A new feature opens its slice; a folder listed as `legacy` in `scripts/ci/feature-slices.json` moves into its slice whole, in a move-only commit, and a folder listed as `stay` keeps its place; the move checklist is in `docs/agent-guide/project-structure.md` § Feature slices. Inside any folder, a folder holds one feature's files or one sub-folder per feature, nested until a folder holds one feature (`io/window/pet/`). A flat folder that lists the files of two or more features side by side and tells them apart by a name prefix or suffix (`filler-*`, `*-section`) is an anti-pattern: split it before adding to it. A folder holding one feature's `wire-*` files in `app/`, or one `*-settings.ts` per backend under `settings/backend/`, is one feature's files and not this anti-pattern.
- A TTS provider is one subclass of `TtsProviderAdapter` (`src/io/voice/tts-providers/`) entered in `TTS_ADAPTERS`. Its speech request, voice schema, health check, display name and default URL and model live in the subclass. Its voice operations are methods of the subclass that call the vendor's HTTP module in `src/io/voice/voices/`. Code that needs one of them asks the adapter.
- One way per concept: the rules live in `scripts/ci/concept-rules.json`, checked by `pnpm rules:check`.
- One owner per shared rule. A guard, timer, revert, or check that several features apply to the same state lives once, in the module that owns that state, and callers ask that owner; a copy at a caller is shotgun surgery. [`CONTRIBUTING.md` § Client anti-patterns](CONTRIBUTING.md#client-anti-patterns) holds the rule.
- Write only the test cases needed to confirm a feature actually works. Piling on test cases for volume's sake is an anti-pattern, not thoroughness. Tests observe behaviour through public interfaces at seams settled before the first test; the rules are in `docs/agent-guide/testing.md`.
- Prefer proven, maintained libraries when they lower overall complexity or raise stability. Check already-installed dependencies before implementing something yourself or adding a package — and never claim "this library can't do that" without checking its docs and types.
- Make architecture decisions with a long-term view. Reject stopgaps that only get past today and must be replaced later.

## Finding code

State a location, a caller, or a behaviour only from a lookup made in this session. What no lookup returned is reported as unverified.

- **Callers and usages of a symbol** → the language server's reference lookup, when the agent has one; TypeScript, Python and Rust each have a server. A text search matches letters, so it misses an aliased import and a re-export.
- **Whether something exists** → an exact text search (`git ls-files '*<name>*'` for a file path). A language server that has just started answers "no references" while it is still indexing: ask again before reporting none.
- **Where a concept lives, with no name to search for** → a semantic or indexed search gives candidates. It also returns results for things that do not exist, so open the file before stating what it does.

## On-demand — read before the task

Code is the source of truth for client behavior, TS contract shapes, and config schemas. The docs below cover what the code cannot state for itself: the contract handed to the backend agent, and human-facing catalogs/conventions.

Read these when the trigger applies; they are not loaded by default.

- **Code location / orientation** → `docs/agent-guide/project-structure.md`
- **Screen positions** (moving or sizing a window, finding the monitor under something, placing anything on screen) → `docs/agent-guide/project-structure.md` § Screen geometry
- **How data moves between modules, and where a new feature goes** → `docs/agent-guide/architecture/map.js` (viewer: `index.html` beside it)
- **Plugins (`plugins/`)** → `docs/agent-guide/plugins.md` — one Rust crate (the `plugins-rust` CI job) per plugin under `plugins/`
- **Building a plugin for yourself, or contributing one** → `coding-agents/yui-dev/skills/yui-plugin/SKILL.md`
- **Connecting Hermes Agent as the backend (WebSocket platform plugin, profile setup, auth)** → `integrations/hermes/README.md`
- **Installing the OpenClaw channel plugin (`openclaw-yui`) as the backend, or repairing that connection** → `integrations/openclaw/skills/yui-openclaw-setup/SKILL.md`
- **Setting up or speaking the daily briefing (any backend agent)** → `skills/yui-daily-briefing/SKILL.md`
- **Waking one YUI character from a backend agent or producer** → `coding-agents/yui-dev/skills/yui-wake-character/SKILL.md`
- **Building a Thread producer for any source (PRs, mail, chat), run by the backend agent** → `skills/thread-producer/SKILL.md`
- **Runtime evidence for a yui platform plugin change (live Hermes gateway, throwaway profile)** → `integrations/hermes/platform/yui/skills/yui-platform-smoke-test/SKILL.md`
- **IO or backend work (chat/STT/TTS)** → `docs/agent-guide/backend-integration.md`
- **Coding-agent Threads (yui-notify plugin)** → `coding-agents/yui-notify/README.md`
- **Checking how a rule is enforced** → `docs/agent-guide/harness-enforcement.md`
- **Build / run / find logs** → `docs/agent-guide/build-run.md`
- **Any UI or visual work** → `docs/agent-guide/design-context.md` (+ `PRODUCT.md`, `DESIGN.md`, and the file under `docs/agent-guide/design/` for each component the change touches)
- **Writing or changing React code (components, hooks, a facade that renders React)** → `docs/agent-guide/react.md`
- **Adding or changing a proactive trigger, an `<observation>` line, a Tier-1 reflex (`reacted:`), or a body/world state field** → `docs/agent-guide/observations.md`
- **`generate_express` Express cue contract, or the `<observation>` (`client_context`) prompt-text format sent to the backend** → `docs/reference/client-context.md`
- **Adding or changing a tool the client exposes to the backend, or checking what each chat transport carries** → `docs/reference/client-tools.md`, `docs/reference/websocket-transport.md`
- **`POST /signals` envelope, buffering, and delivery rules, and the `/presets/<id>/` routes** → `docs/reference/signals-ingress.md`
- **Threads: the `/threads` routes, the store rules, and storage** → `docs/reference/threads.md`
- **WebSocket transport (`chat_api: "websocket"`) frames, reconnect, and limits** → `docs/reference/websocket-transport.md`
- **Motion catalog** → `docs/guide/motions.md`
- **Voice direction per TTS provider** → `docs/guide/tts-emotion/`
- **Logging convention** → `docs/reference/logging.md`
- **Activity record (encrypted front-window log, key, retention, deletion)** → `docs/reference/activity-record.md`
- **Noticing (moments, speaking reasons, decision model, what is sent)** → `docs/reference/noticing.md`
- **TS contract shapes** → `src/contract/types.ts`
