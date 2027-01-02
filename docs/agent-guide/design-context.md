# YUI — Design Context

Before any UI/visual work, read [`PRODUCT.md`](../../PRODUCT.md) + [`DESIGN.md`](../../DESIGN.md), and the file under [`docs/agent-guide/design/`](design/) for each component the change touches. The impeccable skill (`/impeccable`) uses these as its canonical source.

> **Workflow (mandatory for a UI/UX flow the user operates, and for anything new the user sees on or beside her):** it applies to a change in a window, card, control, page or setting the user reads and acts on, to a new step the user takes, and to a new thing shown on or beside her (a note, a prop, a mark, a mesh), whose look is picked from the mock. A change only to what she already performs (her words, an existing motion, the bubble's text and timing), which adds nothing new to see and no control or step, skips it: its decision is asked in text, with a mock only on request. ① Storyboard how the user uses the change, in the issue: one frame per step of each journey it touches (what the user sees, what they do, what shows next), failure paths included; a one-step change is one frame, and a frame where the character moves or performs adds its beats (the real render, the duration, the hand-over to the next beat as a cut or a crossfade with its ms, and whether input works), ② Review existing UI surfaces (`src/ui/`, `DESIGN.md`, `PRODUCT.md`) to align style and patterns, ③ Propose the UI structure/layout to the user in text for confirmation, ④ Create an untracked **standalone mock HTML** outside the repo tree that plays the storyboard frame by frame at the windows' real sizes (the pet window 600×600) for visual approval — shipped UI lives only in `src/`, inspected through `pnpm dev` and `pnpm test:vrt` (`src/**/*.vrt.test.ts`) — then ⑤ Proceed to implementation.

- **Register:** `product` — design serves the character, not marketing.
- **Core tone:** **invisible-by-default, warm-when-present.**
- **Korean interface text:** sentences use 해요체 (`~해요`, `~해 주세요`).
- **5 principles:** ① character is protagonist ② warm when present ③ render state only, no invention ④ legible on anything (transparent window) ⑤ calm, non-intrusive (respect reduced-motion).
- **Prohibited:** SaaS chatbot widget / messenger UI / retro mascot speech bubbles / decorative glass / gradient text.

## Space budgets

A string or line added to these surfaces is measured in the mock before the spec.

- **Speech bubble:** capped by `--yui-bubble-max-h`: 24vh in the character window and never under three lines of speech (`src/ui/surfaces/surfaces.css`), 144 px in a 600 px window; the message and unified windows keep 34vh (`src/ui/tokens.css`). A reply longer than the cap shows one page of whole sentences at a time, turned by the voice (`design/speech-bubble.md`). From a code block or table on, the rest of the reply pins to the end and the top fade hides the first line.
- **Chip column:** starts at `calc(50% + 3.5rem)` (`src/ui/surfaces/surfaces.css`), giving 244 px in the default 600 px pet window. Left-handed characters keep that 244 px column from 8 px inside the left edge, ending chips at `calc(50% - 3.5rem)` (236 px); the `< 9rem` narrow rule fires under 400 px. Measure labels at 12 px.

## Outside references

Pattern lookups for UI work are [component.gallery](https://component.gallery) (component conventions across design systems) and [styles.refero.design](https://styles.refero.design) (DESIGN.md-style systems). Gradient-button packs and spring/bounce motion presets stay out: [`DESIGN.md`](../../DESIGN.md) § Don'ts keeps the UI flat and quiet, with rose as a fill only where the Rose Fill Rule allows it. The character's own spring and bounce moments are hand-written keyframes (`DESIGN.md` § Do). A third-party asset enters the repo with its source and license recorded beside it, as `resources/vrms/AvatarSample_A.PROVENANCE.md` does.
