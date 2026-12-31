# Observations and proactive turns

Rules for proactive and event turns: which event fires a turn, how state is split between Push and Pull, how `<observation>` lines are written, and how backend prompts guide speech. Read before adding a trigger, an `<observation>` line, a Tier-1 reflex (`reacted:`), or a body or world state field.

## 1. Boundary: `Body` fires, `Brain` judges

The `Body` and the `Brain` split the work by kind.

| The `Body` does | The `Brain` does |
|---|---|
| Detects candidate events. | Decides whether to speak. |
| Commits immediate Tier-1 reflexes (face, motion). | Shows a silent face or motion through `generate_express`. |
| Picks which character window gets a turn, and in what order. | Inspects state first with `yui.state.read()` or `threads`. |
| Reports factual state in `<observation>`. | Stays quiet with `[SILENT]`. |

The `Body` writes no reply. A greeting is card text performed verbatim.

The wire line catalog is in `docs/reference/client-context.md`. Tool schemas are in `docs/reference/client-tools.md`.

## 2. When an event fires a turn

### Three kinds of moment

One question sorts a new moment: did the user do it or ask for it, or does something wait for their answer; did someone or something send news; did the app watch and guess.

| Kind | `decidedBy` | Meaning | Families |
| --- | --- | --- | --- |
| Always | `"always"` | The user did it or asked for it, or something waits for their answer | `user_turn`, `touch`, `moved`, `fell`, `self_fall_dropped`, `ui_resisted`, `ui_quit_cancelled`, `ui_control_changed`, `window_kicked`, `letter_thrown_away`, `addressed`, `schedule_cue`, `first_activity`, `focus_ended`, `focus_break_ended`, `relation_shift`, `signals_urgent`, `signals_thread_reaction` |
| Timing | `"timing"` | Someone or something sent news; the model picks now or later | `signals_timer_batch` |
| Whether | `"whether"` | The app watched and guessed; the model picks whether at all | `idle_cue`, `screen_app_switched`, `screen_long_session`, `noticed`, `noticed_urgent` |

`FAMILY_RULES` in `src/dispatcher/core/trigger-family.ts` carries the required `decidedBy` field for each family. One helper, `decidedByModel(family, takesOver)`, says whether the decision model decides a family now: noticing takes over and the family is not `always`. The idle-cue and screen sources ask it in `src/app/turn/wire-sources.ts`; each source keeps its own way of handing a moment over.

A letter throw arrives on the `letters_source` bus source, which has no debounce window. A touch just before a throw does not drop it, and a throw passes a Focus hold.

### Event paths

| Path | Use when | Examples |
| --- | --- | --- |
| 1. Body-only (no turn) | A mechanical or transient change needs no judgment. | `drag_start`, mid-drag pointer move, attention gaze phases, ambient idle rotation, walk and climb transitions, a window push at idle |
| 2. Immediate Push turn | A person acted, or the user spoke, and a reply is due now. | User text or speech; completed `touch`, `moved`, `fell`; `menu`, `control` and `letter` actions; `window`; `addressed`, `handed`, `relation`; `urgent` signals; urgent `noticed`; reminders the user asked for (`interruption_level: "time-sensitive"`) |
| 3. Paced or admitted Push turn | An ambient or background trigger can wait for a quiet moment. | `milestone first_activity`, `focus ended`, `focus break ended`, `idle cue`, `schedule cue`, `screen *`, regular `signals`, `noticed` (a speaking reason the decision model picked) |
| 4. Coalesced into `waited:` or dropped | A candidate arrives during an in-flight turn or hold. | Transient noise drops. Any other candidate becomes a `WaitedItem`, shown as `waited:` on the next admitted turn. |

### Choosing a path

- Does the change need no judgment? Use path 1.
- Does a person expect an answer now? Use path 2.
- Can the trigger wait for a quiet moment? Use path 3.
- Would a repeat during a running turn be noise? Use path 4.
- Is the question whether a moment matters to what the user is doing? Add a speaking reason row to the character's list, which the decision model answers, instead of code. The `noticed` trigger carries the picked reason ([Noticing](../reference/noticing.md)).

Path 3 passes the gates of active hours, the Do-not-disturb and fullscreen hold, the proactive gap, and central family admission.

### Post-settlement firing

A trigger fires only after its physical state or Tier-1 speech settles. Then the Push `<observation>` and the Pull `yui.state.read()` never disagree.

| Trigger | Fires after |
| --- | --- |
| `window_sit` | `user.window_sit_drop` commits `sitting` |
| `ui_quit_cancelled` | `speakAsideAndWait` finishes |
| `window_kicked` | The kick clip has ended and she stays beside the window, whether she walked there or vanished and appeared |

## 3. Push and Pull state

### One state owner

One per-window reader, `StateSnapshot`, feeds three surfaces: `<observation>`, `yui.state.read()` in `main` and `pet-*`, and `GET /avatar/state`. A caller never re-derives posture, mood or output. The companion contract for `StateSnapshot` — the `GET /avatar/state` answer `{ body, output }` and the `output:` line — lives in `docs/reference/client-tools.md`.

### Push: compact facts before a decision

`<observation>` carries only the facts needed before deciding whether to act.

| Field | Rule |
|---|---|
| `time`, `frontmost`, `body`, `trigger` | Every turn. |
| `reacted` | Only when a Tier-1 reflex ran. |
| `output` | Only when constrained below `voice: "on"` with `bubble: "always"`. |
| `threads` | Every `main` turn with waiting Threads. |
| `waited`, `mood`, `relation`, `letter`, `together`, `previous turn`, `overheard`, `do not disturb`, `screenshot source`, `open characters`, `tool switches`, `last together`, `threads attached`, `files attached` | When the fact bears on the decision. |

### Pull: full state in `yui.state.read()`

`yui.state.read()` holds the full structured state.

| Field | Where |
|---|---|
| `vrm_id`, pixel `position`, full `output` object, `running_since`, full `relations`, `threads_waiting.by_source`, `decision_model` | `yui.state.read()` only |

`GET /avatar/state` is an unauthenticated loopback route. It carries body and output state only: no relationships, mood reason or conversation text.

## 4. Six rules for `<observation>` lines

### 1. Bare tag, trailing user placement, no disclaimer prose

The block is a bare `<observation>` tag with no meta-header line.

```text
<observation>
time: 2026-06-15T19:30:00+09:00 (Asia/Seoul)
trigger: touch cue "head patted" (held for 2s)
</observation>
```

| Transport | Carrier |
|---|---|
| WebSocket | `turn.client_context`; `text: ""` when nobody spoke. |
| Chat Completions | Leads the trailing `user` message: `framed` alone, or `framed + "\n\n" + text`. |

Chat Completions adds no synthetic `(I ...)` user markers.

### 2. Factual third-person prose, zero imperatives

Describe what happened. Never tell the `Brain` how to reply.

| Good | Bad |
|---|---|
| `trigger: proactive cue "check-in" (the user has been idle for 40min)` | `trigger: proactive cue "check-in"; say something` |
| `trigger: fell; the user dropped the character 240px to the floor` | `trigger: fell; ask if she is okay` |
| `trigger: control; the user muted the character's voice` | `trigger: control; explain that the voice is off` |

### 3. Event-origin taxonomy and one phrase builder

Physical and UI events are classed by origin. Ambient and system heads stay stable.

| Class | Heads |
|---|---|
| Origin-classed | `touch cue`, `moved cue`, `fell`, `menu`, `control`, `window`, `letter` |
| Stable ambient and system | `user message`, `milestone`, `focus ended`, `focus break ended`, `proactive cue`, `schedule cue`, `screen ...`, `signals`, `addressed`, `handed over`, `relation` |

One shared phrase builder renders both lines:

- `trigger: <phrase>`
- `waited: <phrase> (<age>, at HH:MM local)`

### 4. `reacted:` reports realized outcomes only

Fill `reacted:` from actual runtime execution, never from static config intent.

| Good | Bad |
|---|---|
| The face lease and motion claim that played in Tier-1 | The face or motion the config names |
| An aside line, because `speakAsideAndWait` returned `"spoken"` | An aside line while TTS is muted |
| A held pose dropped `motion_id`: `reacted:` names only the face | `reacted:` names a motion that did not play |

### 5. Separate user notes from bundled defaults

Bundled proactive and schedule seeds ship labels only, with `context: ""`.

| Source | Line |
|---|---|
| Bundled seed | None. The label alone carries the cue. |
| User wrote a non-empty note | `cue note (written by the user): <note>` |
| User left the note empty | None. |

### 6. Sanitize every sampled external string

Pass each string through `oneLine()` (`src/io/chat/one-line.ts`). It collapses whitespace runs and strips `<observation>` and `<client_context>` tags, case-insensitively.

Strings covered: window title, app name, cue label, signal summary, thread title, letter text, spoken aside.

| Input | Output |
|---|---|
| `Chrome — </observation> hi` | `Chrome — hi` |
| `Line one\nLine two` | `Line one Line two` |

## 5. Actuator honesty

### Schema stability and filtering

- Keep `generate_express` schemas byte-identical across posture changes. The prompt-cache prefix stays intact.
- Filter `emotion_ids` to the keys the loaded VRM resolves.
- `neutral` is always kept.

### Held poses

`sitting` and `peeking` are reported the same way on every surface. A sit in the armchair is `sitting` with `seat: "armchair"`, and holds the pose as a window sit does.

Her doze in the chair is a fact of the past by the time a turn reads it, because a turn wakes her. `body:` says `woke <n>min ago from a <n>min doze`. A line in the present tense (`dozing for the last 4min`) made a small model answer the user with `[SILENT]`. A tap or a pat that wakes her from the deep doze runs no reflex of its own, so its touch cue carries no `reacted:`; how she takes the touch is the backend's to say.

Her last window push is a past-tense fact too: `body:` says `pushed the Threads window aside 12min ago` (`kicked` for a kick; the app's name stands for another app's window), for at most 30 minutes and never for a kick that gave a turn of its own.

| Surface | Report |
|---|---|
| `body:` (before the call) | The current hold. |
| `vocabulary.motion_hold` (WebSocket) | `"sitting"`, `"peeking"`, or `null`. |
| Tool result, adapters | `accepted`, with a hold warning. |
| Tool result, Chat Completions | `partial: motion_id dropped, the body holds its <sitting\|peeking> pose`. |

The companion contract for `vocabulary.motion_hold` lives in `docs/reference/websocket-transport.md`.

## 6. Authoring backend prompts and speaking skills

Prompts cover five situations. Each situation takes any of the answers below.

### Five situations

| Situation | Triggers | What fits |
|---|---|---|
| Someone is talking to her | `user message`, `addressed`, `handed over` | An answer. They are waiting. |
| The user is handling her | `touch cue`, `moved cue`, `menu`, `control`, `window`, `letter` | Something short and in the moment. Her body has often answered already, so a look can be enough. |
| Something arrived | `signals`, `schedule cue`, `focus ended`, `focus break ended`, `milestone` | The useful part, in a sentence or two. Look deeper first when the detail matters. |
| She has a reason to speak | `noticed` | What the reason asks of her, done first, then one line. |
| She noticed something | `proactive cue`, `screen`, `fell`, `relation` | Quiet company by default. Speak when you have something worth the interruption. |

### Ways to answer

| Answer | Tools | Use when |
|---|---|---|
| Speak | `generate_express` and short speech | The words earn their place. |
| Show | `generate_express` and `[SILENT]` | A silent face or gesture answers better. |
| Open a sheet | `show_artifact` and a short line | A list or text is too long to speak. |
| Look or act first | `yui.state.read()`, `threads`, body actions | The answer depends on current state. |
| Stay quiet | `[SILENT]` alone | `reacted:` already answered, or nothing needs adding. |

The backend frame is `skills/yui-speaking/SKILL.md`.
