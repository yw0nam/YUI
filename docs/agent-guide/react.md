# React conventions

Current-state rules for React code in `src/ui/`. Each rule gives its reason. A file:line example follows where the repo has one. Tests follow [`testing.md`](testing.md) § React components.

## 1. Separation

- A component does one thing. Split it into child components when it passes about 150 lines, so each part stays readable. This is a guide, not a CI rule.
- Export one component per file. A small helper component used only in that file may sit beside it, so the helper needs no file of its own: `src/features/quick-controls/ui/body/vrm/vrm-row.tsx:14` (`Actions`).

## 2. Reuse

- Promote code to a shared place when a second screen needs it, not before.
- Generic controls live in `src/ui/controls/<name>/`. A control Base UI offers is built on it and keeps Base UI's standard behaviour (`src/ui/controls/tabs/tabs.tsx:7`); the Disclosure, the DisclosureRow (`src/ui/controls/disclosure-row/disclosure-row.tsx`) and the CautionRow (`src/ui/controls/caution-row/caution-row.tsx`) stay a native `<details>` with one `Chevron`, and the Switch and the Button (`src/ui/controls/button/button.tsx`) are native buttons of ours. A text or icon button of the settings panel, the Ask cards, the text input, Things to do, the speech bubble and its plate, the Command reply, the signal details sheet, the Artifact window, the Threads window, the unified chat, the boot-failure notice and the render-failure fallback is a `Button`, or `yui-btn` with its data attributes where vanilla code draws it; a pill that floats over the desktop is a `FloatingChip` (`src/ui/chips/floating-chip/floating-chip.tsx`); a layout class of the caller's own goes on its `className`. A button that only shows a short text is a `Toggletip` (`src/ui/controls/toggletip/toggletip.tsx`), and a hint on a control that does something else is a `Tip` (`src/ui/controls/tooltip/tooltip.tsx`). Keep them controlled-first, with no store and no i18n inside, styled through `className` and data attributes.
- The settings panel's shared owners are `Row` (`src/ui/controls/row/row.tsx`), `SectionHead` (`src/features/quick-controls/ui/sections/section-head/section-head.tsx`), `SwitchRow` and `StoreSwitchRow` (`src/features/quick-controls/ui/switches/`) and `setValue` (`src/features/quick-controls/ui/sections/set-value/set-value.ts`); a page uses them instead of its own markup.
- An app-unique part shared by two features gets its own folder `src/ui/<part>/`, so both features import one place: `src/ui/listbox/` (used by `src/ui/commands/command-list.ts` and `src/features/unified/ui/mention-picker.ts`), `src/ui/copy-text/` (the setup prompt and the render-failure fallback), `src/ui/signals/` (the `SourceLine` component, drawn by the bubble's quote slot, the signal details sheet and History) and `src/ui/react-root/` (the settings, Threads, Developer Tools and Character menu windows, the input box, its lists and the Command reply in the pet, message and unified windows, the unified window's cast chips, the status label, signal chips, delegation chip and Ask chip, the chip column's fold button, the Threads chip and the boot-failure card in the pet window, and the speech bubble's shell, its quote slot, reasoning disclosure and backlog, and the message plate).
- Logic that two screens share is one hook: `src/features/quick-controls/ui/asset-list/use-asset-list.ts:101`.
- A duplicate found later is merged when one of its files is next touched.

## 3. Folder layout

- Group files by feature, inside the layered `src/` (AGENTS.md § Engineering principles).
- Inside a feature folder, use these files:
  - `<x>.ts`: the `create*` facade.
  - `<x>-view.tsx`: the view. Example: `src/features/threads/ui/window/threads-tab.ts` with `threads-tab-view.tsx`.
  - `use-<y>.ts`: a hook, in its own file.
  - `<x>.css`: the styles.
  - `<x>.test.tsx`: the test, beside its source.
- Do not add a new barrel `index.ts`. The existing `src/ui/controls/*/index.ts` and `src/ui/ref-mount/index.ts` stay.

## 4. Component shape

- Write `export function X({ a, b }: XProps)`, with `interface XProps` directly above it. Example: `src/ui/ref-mount/ref-mount.tsx:5` and `:13`.
- Use named exports only. Do not use a default export.

## 5. Facade and root

- A React root is mounted by its `create*` facade through `mountReactRoot` (`src/ui/react-root/mount-react-root.tsx`), which renders with `flushSync` inside one error boundary, so a caller can read the DOM right after the call: `src/features/quick-controls/ui/quick-controls.ts` (`mountReactRoot(...)`). A window may hold several roots, one per facade: in the pet window the input box, `/` list, Command reply, status label, signal chips, delegation chip, Ask chip, the chip column's fold button and the Threads chip each mount one, and the boot-failure card mounts its own when boot fails.
- A part of a view that may fail on its own data renders inside `RenderBoundary` (`src/ui/react-root/render-boundary.tsx`), so its failure stays inside it: `src/features/quick-controls/ui/settings-panel.tsx` (`RenderBoundary`).
- The facade keeps its signature, so the wiring in `src/app/` stays plain: `src/features/quick-controls/ui/quick-controls.ts` (`createQuickControls`).
- The facade owns the logger and passes `log` to the view. The view does not create one: `src/features/quick-controls/ui/quick-controls.ts` (`createLogger`), `src/features/quick-controls/ui/together/group-chat/group-chat-row.tsx`.
- Views call `t()` from `src/ui/i18n.ts` directly: `src/features/quick-controls/ui/body/vrm/vrm-row.tsx:7`.
- A facade may compute a label once when it is both the visible text and the element's accessible name: `src/features/ask/ui/chip/ask-chip.ts:92`.

## 6. State and stores

- Keep state only for what changes and cannot be computed. Compute derived values during render, so they never drift.
- Give each piece of state one owner. Lift it to the closest common parent, so both readers see one value.
- Use one `status` value in place of boolean flags, so two flags cannot contradict each other.
- A facade publishes what its view draws through `createDrawStore` (`src/ui/react-root/draw-store.ts`), whose `set` renders before it returns, so a caller reads the DOM at once: `src/ui/input/text-input.ts:116`.
- Read a store with a stable snapshot through `useSyncExternalStore` directly: `src/features/quick-controls/ui/sections/key-row/key-row.tsx:41`.
- Read a source whose read returns a fresh object on every call through `useSnapshot` (`src/ui/use-snapshot/use-snapshot.ts:9`). It keeps one value until the source notifies, so React sees no change between notifies: `src/features/quick-controls/ui/proactive/proactive-page-view.tsx:48`.
- `useNotify` (`src/ui/use-snapshot/use-notify.ts`) re-renders a component that reads the source itself: `src/features/quick-controls/ui/preset/preset-scope.tsx` (`useNotify`).
- Do not add a global state library.

## 7. Effects

- Put logic caused by a user action in its event handler, not in an effect: `src/features/quick-controls/ui/sections/key-row/key-row.tsx:66` (`handleBlur`).
- Use `useEffect` only for subscriptions, timers and outside systems. Each one returns its cleanup: `src/features/quick-controls/ui/connection/chat/chat-section.tsx:139`.
- Use `useLayoutEffect` only for work that must land before paint: a DOM measurement, a focus move, or mounting a vanilla piece. Example, a focus move: `src/features/quick-controls/ui/sections/key-entry/paste-key-row.tsx:33`. Example, a DOM write before paint: `src/features/quick-controls/ui/sections/key-row/key-row.tsx:55`.
- Before adding an effect, read https://react.dev/learn/you-might-not-need-an-effect.

## 8. Refs and handles

- `ref` is a prop (React 19). Do not use `forwardRef`. The repo has none.
- A parent drives a child imperatively only through a `handle: Ref<XHandle>` prop and `useImperativeHandle`: `src/ui/controls/tabs/tabs.tsx:42` and `:57`.
- Type the prop as `Ref<T>`, not `RefObject<T | null>`. The `child-handle` concept rule rejects the `{ current: null }` literal and a `RefObject<…Handle>` or `RefObject<…Commit>` prop.

## 9. Styling

- Colours, type sizes, radii and durations come from the `--yui-*` tokens in `src/ui/tokens.css`, not a literal value, so both themes and the user's text size reach every component. The visual rules themselves live in `DESIGN.md` and `docs/agent-guide/design-context.md`.
- Name class names in BEM, as `yui-<block>__<element>`: `src/features/quick-controls/ui/sections/status-line/status-line.tsx:35`.
- Show state as an `is-*` class or a data attribute rendered from state. Example: `src/features/quick-controls/ui/body/vrm/vrm-row.tsx:61` (`is-remove-armed`).
- Compose conditional classes with `clsx`: `src/features/quick-controls/ui/voice/speaker/speaker-row.tsx:59`.
- A React component never changes its own DOM classes with `classList`. React renders the class from state, so React and the DOM cannot disagree.

## 10. Imperative islands

- Hot paths stay imperative behind refs. Per-frame or per-token updates would re-render React too often. These islands exist today:
  - streaming bubble text and the typewriter, written into the bubble's scroll element, which React renders empty: `src/ui/message/typewriter.ts`, `src/ui/message/speech-bubble-view.tsx`. The bubble's float, frame and box also host foreign nodes whose React child lists stay static: the backlog's panel before the frame and toggle inside it (`src/ui/message/backlog.ts:55-56`), the message plate prepended into the frame (`src/ui/message/message-plate.ts:68`), and the cloud outline's two SVGs prepended into the box (`src/ui/cloud/cloud-frame.ts:51`). Inside the scroll element, the quote and the reasoning disclosure are React roots of their own, whose children are written only through their draw stores: `src/ui/message/quote-slot.ts`, `src/ui/message/reasoning-disclosure.ts`.
  - input-slot anchoring: `src/app/stage/wire-pet-stage.ts:63`
  - the hit-test sampler and its selector contract: `src/io/window/pet/hit-test.ts`, `src/ui/surfaces/interactive-overlay.ts:20`
  - the three.js stage: `src/renderer/frame-loop.ts`
  - xterm: `src/features/threads/ui/terminal/terminal-view.ts`
- Mount a vanilla piece inside a view through `RefMount`, which takes a `mount` callback and renders its own host `div`: `src/features/threads/ui/window/thread-pane.tsx:74`.
- Put a vanilla element first inside an element the view already renders, with no host of its own, through `usePrepended` (`src/ui/use-prepended/use-prepended.ts`): `src/features/character-menu/ui/name-plate.tsx:32`.

## 11. Memoization

- Do not add `React.memo`, `useMemo` or `useCallback` without a measured need.
- The React Compiler stays off. Its spike (#2272) failed 67 unit tests, because views call `t()` and read store values during render, and the compiler caches both. It can be turned on once views read the locale and store values through subscriptions (§6), and Biome's `useReactCompiler` rule is available.

## 12. Existing code

- Code written before these rules is fixed when its file is next touched:
  - props typed inline or as `props:`: `src/features/quick-controls/ui/sections/server-line/server-line.tsx:15`
  - hook files without the `use-` prefix: `src/features/quick-controls/ui/sections/endpoint-fields/endpoint-form.ts`
  - literal `oklch(...)` colours outside `tokens.css`: `src/ui/scroll-fade/scroll-fade.css`, `src/ui/surfaces/surfaces.css`
  - test files named `qc-*.test.tsx`: `src/features/quick-controls/ui/history/qc-history.test.tsx`
  - abbreviated class names such as `yui-plg-*`: `src/features/quick-controls/ui/plugins/plugin-parts.tsx` (`yui-plg-chev`)
- The concept rules in section 13 list today's violations as their baseline, and a baseline only shrinks.

## 13. Enforced by CI

Rules live in `scripts/ci/concept-rules.json`. Biome rules live in `biome.json`.

| Check | Rule | Catches |
| --- | --- | --- |
| `pnpm rules:check` | `react-forward-ref` | `forwardRef` in `src/**/*.ts` and `src/**/*.tsx` |
| `pnpm rules:check` | `react-class-list` | `.classList.` in a `.tsx` file, tests excluded |
| `pnpm rules:check` | `class-join` | `.filter(Boolean).join(" ")` or an array literal's `.join(" ")` in a `.tsx` file, tests excluded |
| `pnpm lint` | `useExhaustiveDependencies` | a hook whose dependency list misses a value it reads |
| `pnpm lint` | `useHookAtTopLevel` | a hook called inside a condition, a loop or a nested function |
