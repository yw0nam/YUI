# YUI

Embodied desktop-pet frontend (the body) for the selected backend agent (the brain): it renders a VRM character, fires candidate events at the backend, and performs whatever the backend sends back. Judgment lives in the backend, so the language here is about _firing_ (detecting, routing, ordering, naming a topic) and _performing_, never about writing what a character says. This glossary is the canonical vocabulary; issue titles, test names, and proposals use these terms.

## How terms are named

- A character's relation to the user, or to another character, is a relationship between two people. Its parts are named with the words people use about a relationship.
- Anything the user sees or feels is named with a plain word that a reader, a non-native English reader too, understands without the code. Measurement and engineering words (band, tier, slot, bucket) are not used for it.
- Each definition says, in plain words, what the user sees.
- Internal implementation names that no user sees are outside this rule.
- A technical concept (a transport, a protocol, a config key or value, an API, a type) takes the term established products and specs use for the same thing, found by a web search before the term is added or renamed. Its entry cites the sources. A word the repo coins, or one that names a single property of the concept, is not used.

## Language

### Split of responsibility

**Body**:
YUI itself — VRM rendering, sensing, I/O surfaces, and the card it sends on the request transports. Holds no judgment.
_Avoid_: head, client-side brain, frontend agent

**Brain**:
The selected backend — judgment, memory, and the agent loop.
_Avoid_: server, LLM (as a component name)

**Backend**:
The service a preset's chat connection talks to: an agent, over the WebSocket transport, or a server that speaks Chat Completions, such as an OpenAI-compatible endpoint that only serves a model. The brain is whichever backend the user selects.
_Avoid_: server, LLM (for the connection's target)

**Agent profile**:
A backend agent's own home for one persona: a Hermes profile, or an OpenClaw agent with its workspace. It holds the persona file `SOUL.md`, the character's tastes skill and the shared YUI skills.
_Avoid_: profile (alone, for a Preset, a Card or an agent profile)

**WebSocket transport**:
The transport `chat_api: "websocket"` selects: one persistent `/ws` WebSocket between a pet window and a backend agent, over which either side starts a turn, the client runs its tools, the backend sends Asks, delegations and its command list, and the client sends Answers and commands. Its frames are in `docs/reference/websocket-transport.md`.
_Avoid_: push, push mode, push socket, socket mode, streaming API

Sources (read 2026-12-15): Socket.IO client option `transports` value "websocket" (https://socket.io/docs/v4/client-options/); RFC 6455 "The WebSocket Protocol" (https://datatracker.ietf.org/doc/html/rfc6455); MDN `WebSocket` (https://developer.mozilla.org/en-US/docs/Web/API/WebSocket); OpenAI Realtime API "Connect via WebSocket" (https://developers.openai.com/api/docs/guides/realtime-websocket).

**Firing**:
Client-side detection that a candidate event occurred, the choice of which character receives a turn for it and in what order, and the topic the backend is told to address.
_Avoid_: triggering judgment, writing the reply

**Judgment**:
The brain's decision, once a character has the turn, whether it speaks and what the words are. Silence is expressed as empty speech text or the bare `[SILENT]` token, never dropped by the client.

### Turn lifecycle

**Turn**:
One backend round trip, from the moment the dispatcher admits a trigger until the reply's audio has drained. A local reaction that never reaches the brain is not a Turn.
_Avoid_: request, exchange, interaction

**Trigger**:
The event that makes a turn a candidate — typed text, a voice segment, a physical poke, a schedule tick, another open character's reply naming this character through `address_character`. The turn carries its kind in `TriggerMeta.kind` (`src/contract/types.ts`). Firing a trigger is not a decision to speak.
_Avoid_: intent, command, prompt

**Trigger headline**:
The one `trigger:` line of the client context that names what fired a turn. The backend reads it, so it is the words the backend sees.
_Avoid_: trigger line (for the bubble's line), headline

**Trigger line**:
The line in the bubble's quote slot that says why she spoke on a turn she started: a schedule cue's time and label, an idle cue's label, the first meeting, a screen switch, or another character's name. A waited turn adds `+N` for its other members and signal groups. The bubble draws it, and the reply after it is the backend's. A user turn quotes the user's message instead.
_Avoid_: reason, why line, trigger headline

**Handoff**:
An addressed turn whose sender passed the user's message on with `address_character` `handoff`; the receiver's trigger carries that message verbatim, and her reply answers the user.
_Avoid_: transfer, delegation, forward

**Guardrails**:
The gate a trigger passes on arrival and before it takes a turn's slot: a debounce, then the rate limit. It answers whether to _bother_ the brain, never what the brain should say. A candidate that do-not-disturb or the proactive gap holds waits in the waiting list instead.
_Avoid_: filter, policy, throttle

**Do-not-disturb**:
The device-wide hold a running Rest or Focus sets, started from the Character menu's Rest list or the tray's Rest item, that holds every self-fired trigger in every pet window: idle and schedule cues, screen watch, the once-a-day milestone, Thread reactions a count or a wait starts, and signals, urgent ones included. The dropped cue of a fall she started herself is dropped rather than held: it never waits and never goes out once it is off. Held idle cues, screen watch, the once-a-day milestone and schedule cues wait in the dispatcher's waiting list and go out together once it is off, unless they expired first; a user message carries the ones that do not expire on user activity. A count or wait reaction waits until it is off. Held signals stay in their buffers, at most the 5 newest groups per buffer. User input, gestures and addressed turns still pass. A Threads-chip tap still starts its reaction, and the chips stay on screen without wiggle or pulse. An unsolicited backend-started WebSocket turn arriving while it holds is dropped at local playback for that turn. An Active hours `off` span holds the same triggers in that character's pet window only, and is shown as Quiet. Step aside and the screen lock also hold her own turns, but they are not Do-not-disturb: they never write it.
_Avoid_: quiet mode, mute

**Rest**:
The hold on her own turns that a user starts from the Character menu's Rest list or the tray's Rest item. It runs one Rest choice until that choice ends, until End now stops it, or until the user turns it off. While it runs, do-not-disturb holds her, and the status label and the Rest pill show its end. Stored under `yui.dnd`.
_Avoid_: snooze, pause, break

**Rest choice**:
One of six choices a Rest starts: For 1 hour, Until tonight (00:00), Until tomorrow morning (08:00), Until I turn it off, and the two Focus choices. Until tonight is not offered from 00:00 to 07:59. The end of a choice is set when it starts.
_Avoid_: mode, option, setting

**Focus**:
A Rest choice of 25 or 50 minutes. It holds her own turns for that long, and the Rest pill and the status label count its minutes left. Focus is not keyboard focus, which is the window or control that takes typed input.
_Avoid_: focus mode, pomodoro, session

**Waiting list**:
The dispatcher's one ranked list of self-started candidates that cannot speak now, because do-not-disturb, Step aside, the screen lock, the proactive gap, absence, a running turn or the rate limit holds them. Entries rank by class (now, scheduled, room), then by age, and at most 10 wait. Each expires by its own rule: a first meeting or addressed line at the end of its day, a schedule cue after its grace window, an idle or screen reaction on the user's next activity. At a free slot the admissible entries go out together. Signal groups wait in their own buffers, not in this list.
_Avoid_: queue, backlog, pending list

**Candidate record**:
The one line a pet window writes to the turn-record file for each self-started candidate when it ends: when it ended, its kind and label, its due time, the holds that kept it waiting (`dnd`, `gap`, `away`, `cap`), and its outcome (`spoken`, `silent`, `expired`, `dropped`), with a reason when it expired or was dropped. A detector the user turned off writes no line, and a candidate still waiting when the app quits writes none. `yui.waiting.ended` reads them.
_Avoid_: skip record

**Waited turn**:
The turn a free slot sends for several waiting entries (the bundle): its trigger is the top-ranked entry, and the others ride with it as waited items, with the buffered signal groups. When the user speaks first, the entries that do not expire on activity ride on the user's turn. A waited turn counts once against the rate limit.
_Avoid_: batch, catch-up turn

**Active hours**:
A character's list of spans. Each span has a start time, an end time and a pace: More, Normal, Less or Off (stored `high`, `normal`, `low` or `off`). In a pet window, a span's pace multiplies the base pace, and the product scales both the proactive gap and the idle cue minutes: More halves it and Less triples it, while Normal and Off leave the span out of it. Off holds the same triggers as do-not-disturb, in that pet window only. An hour no span covers is Normal. A span whose end is before its start runs past midnight, and equal start and end cover the whole day. Where spans overlap, the span that started most recently before the minute wins; on a tie, the later span in the list wins. The card's `extensions.yui.active_hours` is the default, and the Persona page edits the spans per character.
_Avoid_: band, level, schedule, quiet hours

**Quiet**:
The text the status label and the Rest pill show while an Active hours `off` span covers the current time, with its end: "Quiet · until 12:00" on the status label, "Quiet · 12:00" on the Rest pill. The span holds her own turns as a Rest does, but it is not a Rest: the Rest list does not end it, and it ends with the span. "Quiet hours" and "quiet mode" are not terms; name the span by its Active hours entry.
_Avoid_: quiet hours, quiet mode, Rest (for a span)

**Base pace**:
The device-wide pace (Less, Normal or More; stored `low`, `normal` or `high`, default Normal) set by "How often she speaks up" at the top of the Proactive page. Every pet window multiplies it by its character's span pace, so it scales the proactive gap and the idle cue minutes the same way a span does.

**Proactive gap**:
The wait in one character's pet window after any of her turns starts, user or proactive, spoken or silent, before a proactive source may speak up on her own. Another character's turn does not start it. Shown as "Wait after a conversation" under Advanced on the Proactive page, stored per character as `yui.proactive-pacer-gap` (default 10 minutes; 0 disables it). Each pet window scales it by the base pace times the span pace.
_Avoid_: quiet gap, pacer gap, global gap

**Chain cap**:
The most addressed turns one window answers in a row without a user turn in between; `addressed_chain_max` in configs/guardrails.json, overridable on the Together page. Each admitted addressed turn tells the backend how much of that budget it has used. The next one is dropped with reason `addressed_cap`.
_Avoid_: ping-pong cap, chain limit, addressed limit

**Tier**:
How a trigger is routed. Tier 1 is performed locally with no backend call; tier 2 becomes a turn.

**Trigger cue**:
Metadata about a schedule/proactive firing source (label, user-authored context, timing), forwarded client→brain. Includes built-in touch/gesture cues.
_Avoid_: bare "cue"

**Express cue**:
The one-way `generate_express` instruction, brain→client: emotion (with an optional strength), motion, and a voice direction, carried out-of-band, streamed per beat and applied when the sentence it belongs to starts playing. Never inline markup inside speech text. A cue is a beat for one sentence of speech, while a Mood lasts between turns; the beat-only emotions (surprised, thinking, curious) are cues and never a Mood.
_Avoid_: bare "cue", expression command, tag, control token

**Voice direction**:
The cue's `voice` object, per-sentence direction for the TTS voice, in the shape the active TTS provider declares.
_Avoid_: voice tag, caption, emotion text

**Voice schema**:
The JSON Schema subset in which a TTS provider adapter declares its voice direction; published as `voice_schema` with its `voice_spec_id`.

**Instant reply**:
Her spoken reaction the moment the user touches or moves her (head pat, drag-held, window-sit, peek, drop, touch), or puts the Quit pill back during a Quit take: she answers at once, with no thinking filler first.
_Avoid_: reflex turn, reflex gesture, reflex cue

**Background marker**:
The placeholder user-content text on turns with no real user utterance.

**Client context**:
The per-turn block of plain-text `key: value` lines with the environment and trigger state the client injects ahead of the utterance, inside `<client_context>` tags under a header line that marks it client-injected and its quoted values as data.

### Presence & body

**Screen points**:
The client's one unit for screen positions and sizes: global logical points, top-left origin, y down. `src/io/window/geometry/tauri-frame-window.ts` is the one module that calls Tauri's window, monitor and cursor geometry; every consumer uses its `ScreenWindow` and `ScreenMonitor`.
_Avoid_: physical px, logical px, device px

**Body box**:
Where she stands, as her rest-pose outline carried by her drawn left-right and near-far position: its bottom centre is her feet, its span at them is her width, and the head bone over them is her height. The grounding's lift and a perch's seat alignment do not move it.
_Avoid_: live box, bounding box, model box

**Footprint**:
Where she stands in screen points: her feet, her body box and her seat, read through the footprint reader; her body, not her window, meets a screen edge. A position inside her own window's px may still come from the renderer.
_Avoid_: anchor, window position

**Posture**:
The character's current physical state: `standing`, `sitting`, `peeking`, `dragging`, `walking`, or `climbing`. Sent to the brain as context on the `body:` line.
_Avoid_: state, pose, stance

**Perch**:
The character resting on a foreign window's edge or the Threads window's; the supporting window is reported as `perched_on`.

**Grounded motion**:
A motion whose clip keeps the character standing on the floor. While one plays, the renderer moves the whole model up or down so its lowest sole sits on the floor.
_Avoid_: floor motion, standing motion

**Custom motion**:
A `.vrma` clip the user added from Settings › Body › Motions. It is a motion id of its own that plays once, its name is the id the agent sees, and every character can use it in place of a built-in clip, in a rotation, or as a cue. The list is shared by every character; where a character uses one is that character's choice.
_Avoid_: user clip, imported motion, my motion

**Ambient (Tier 1)**:
Backend-independent idle life — blink, small eye movements, sway, breath, look-around, and a head accent when a sentence starts. Look-around stays at centre while Attention is active and Tier 1 plays the listening nod. Runs always; under reduced motion only the blink stays.

**Attention**:
While a conversation phase holds, she looks at the user instead of following the cursor. `composing` (the user types) adds a light head roll, `listening` (the user speaks) adds brief aversions and nods, `waiting` (a reply is being prepared) looks up and to the side between passes toward the user, and `speaking` (she speaks) adds brief side and down aversions and a short linger on the user after speech ends. When several hold, speaking wins over waiting, listening and composing. The phases are held through the renderer; no signal holds them yet.
_Avoid_: gaze mode, focus

**Filler**:
A short client-side utterance from a pool, covering the silence between a firing and the brain's first speech, or announcing a Thread reaction or her Ask window opening. It is stagecraft, not thinking, and never influences what the brain says.
_Avoid_: thinking, placeholder, stall

**Settings visit**:
Her travel from her desktop spot onto the settings stage when the settings window opens, and back home when it closes. Its entry comes from an Entry set. The stage peek pin, which holds her hips beyond her window's edge for an edge entry clip, holds no Posture and is not a Perch.
_Avoid_: summon, follow, come-along

**Entry set**:
The kind of entrance she makes on the Settings stage, chosen by her Mood in force, or neutral when none is in force: `stage.entry_sets` in `configs/avatar.json` names each set's emotions and entry clips (shipped: glad, plain, glum), and a Settings visit picks one of its set's clips; plain takes any emotion no entry set lists. With an angry Mood she comes to the stage with no entry clip and sulks there, playing `sulk` once she is docked.
_Avoid_: entry type, entry family

**Page reaction**:
The short reaction she plays once when she enters a settings page, and again when a shown change (body, voice or pace) appears. Idling follows it.
_Avoid_: cue, page animation

**Step aside**:
She leaves the screen. Every open character window and its floating companions (the popped-out message window, the Character menu window and the Ask window) leave the screen where they stand, rendering stops, her locomotion stops, her speech is cut, and her self-started turns wait. It never writes Do-not-disturb. It starts from the Character menu's Step aside item or the tray's first item. **Resume** (the tray's first item once she has stepped aside, or the summon hotkey) brings her back where she was. A manual Step aside is not kept across a restart. On Windows, "Step aside in presentations" (Motion and desktop settings page; not shown on macOS) also steps her aside while the OS reports presentation mode, and that ends at the presentation's end or on Resume. The screen lock is a separate hold: while the screen is locked every character window suspends (rendering, locomotion, speech, self-started turns) but does not hide.
_Avoid_: hide, minimize, away mode, pause

**Click-through**:
Her window ignores the mouse, so clicks reach the app behind her. It is kept per character window across a restart. The Character menu's Click-through item turns it on or off for that window, and the tray's Click-through check does so for every window: a click on the check sets each character window to the check's new state. The check is on while any character window has Click-through on. While it is on, the status label shows "Click-through". The mouse cannot reach her, so the way to type is the summon hotkey (CmdOrCtrl+Shift+Y by default, set in `configs/hotkeys.json`): it shows and focuses her window, then you type. The local `/` key works only while her window already has focus.
_Avoid_: passthrough, ghost mode, mouse-through

**Dominant hand**:
The per-character setting on Settings › Body, Right (default) or Left, that picks the hand she works tool panels with. A left-handed character plays her tool clips mirrored and lays the panels out reflected left to right.
_Avoid_: handedness, main hand

**Entrance**:
At app launch only, the unbound main character appears on screen for the first time by climbing up from the bottom edge of the monitor her window sits on, then landing on the floor line at her horizontal spot. Skipped under `prefers-reduced-motion: reduce`, when suspended, on bound pet windows, and on window reloads or preset switches. Fires no trigger.
_Avoid_: launch animation, intro, climb-in, peek-in

### Relations

**Relation**:
How a character feels about the user, or about another character, as it grows or sours over time. The client keeps it as one number from −20 to 20 with the reasons for its last 20 changes, and the user sees it as an Attitude. Sent to the brain as the `relation:` line; the brain moves it with the `rate_relation` tool.
_Avoid_: stance, affinity, opinion, feeling

**Attitude**:
How a character treats the other person, read from the relation: `hostile` (≤ −12), `cold` (≤ −4), `neutral`, `warm` (≥ 4), `close` (≥ 12). The settings window shows 적대 / 냉담 / 보통 / 호감 / 친밀.
_Avoid_: band, level, tier

**Closeness**:
How close a character is to the user, in three steps that pick her touch and idle motions: `closer` (attitude warm or close), `neutral`, `distant` (attitude cold or hostile). The settings window shows 가까움 / 보통 / 멀어짐.
_Avoid_: band group, stage, level

**Relation shift**:
The moment a character's Relation toward the user crosses into another Attitude, in either direction. Her pet window plays a staging for it, and when the backend's rate_relation caused it she gets a turn.
_Avoid_: emotion change, band change, rank up, level up

**Mood**:
The emotion one character stays in between turns. Only the backend sets it, through the `set_mood` client tool: one of six emotions (sad, happy, relaxed, sleepy, angry, embarrassed), a strength (low, medium or high) and a one-line reason. It is stored per character under `yui.<id>.mood`. It fades by itself as it is read, each emotion with its own half-life, and it reads as none once it falls under its floor. The client never sets or changes it on its own. It shows on the Settings stage's foot, on her resting face at a low weight, in the `mood:` line of `<client_context>`, and in `yui.state`. The device-wide Mood switch turns all of that off without erasing the stored Mood.
_Avoid_: feeling state, emotion state, vibe

**Together**:
The day she and the user first met, written once per character under `yui.<id>.together`, and the count of calendar days from it, the first day being day 1. It is sent as the `together:` line of `<client_context>` and in `yui.state`. It is not `last together`, the local time of her last recorded presence (`yui.last-together`), nor the Together page of settings, which holds, among others, the Relations and Mood switches.
_Avoid_: anniversary, days together

### Threads

**Thread**:
One outside conversation a producer posts for the user to read, with an id, source, state, and entries; replying to its source is the backend agent's job.
_Avoid_: session, ticket, inbox

**Ask**:
One to four questions held open together for the user, which the backend asks in a character's own chat over the WebSocket transport (an `ask` frame). It has an `ask_id`, an optional `title`, and `questions`, each with an `id`, prompt, optional choices, and whether free text is accepted.
_Avoid_: prompt, request

**Answer**:
The user's reply to every question in one Ask: an `answers` map from each question `id` to its `QuestionAnswer` (a choice id, several choice ids for a multi-select question, text, or both). It travels together as one `answer` frame.
_Avoid_: reply, response

**Settings request**:
An agent's pending change to settings that need the user's Allow, shown on its own card in the Ask window. Unlike an Ask, the client raises it, not the WebSocket transport. The user answers it with a decision: the paths they allow, and an optional note.
_Avoid_: permission prompt, approval dialog, access request

**Plugin request**:
An agent's pending add, update or removal of a plugin that needs the user's Allow, shown on its own card in the Ask window. Like a Settings request, the client raises it, not the WebSocket transport. The user answers it with Allow, with the values typed for the card's secrets, or with Deny.
_Avoid_: plugin prompt, install dialog, plugin approval

**Ask window**:
A character's own window beside her pet window that shows the cards waiting for the user's answer — her Asks, Settings requests, Plugin requests and Access requests — one at a time, with a pager.
_Avoid_: request window, Ask slot, prompt window

**Ask chip**:
The pill above a pet window's input while any card waits. It opens her Ask window, shows the nearest deadline once 나중에 hides the window, and offers a retry when the open failed.
_Avoid_: pending chip, request chip

**Backend command**:
A command the backend states in `ready.commands` and runs when the user types `/name` in the text input; WebSocket transport only. Its output is a Command reply, never a Turn.
_Avoid_: slash command (for the client side), Trigger

**Skill command**:
A plugin skill, or the built-in `add-plugin` skill, that the user runs by typing `/<plugin>:<skill>` or `/add-plugin` in the text input, on every transport. Its turn is an ordinary user turn that carries the skill's body; the speech bubble quotes the message with a `/<name>` chip.
_Avoid_: slash command, Backend command

**Command reply**:
The text a Backend command printed, shown above the input until closed and written to the client log; never spoken and never a Turn. Over WebSocket, it travels as a `command_reply` frame.
_Avoid_: reply panel, Answer

**Waiting Thread**:
A Thread in `input-required` that the user has not marked read since the producer's last update.
_Avoid_: unread, pending

**Attached Thread**:
A Thread the user put on the main character's chat input with the Threads window's Attach to chat, shown as a chip; the next send, typed or spoken, carries it by id as that turn's `threads attached:` block, and the chip clears.
_Avoid_: reference, link, pinned Thread

**Threads window**:
The window `threads` where the user reads Threads and works in Terminals; it grows out of the Threads chip, or opens without the grow on the Terminal tab from the tray's Terminal item and on either tab from the Character menu's Threads and Terminal items, moves and resizes on its own, and first opens beside the main character; its head switches between the Threads tab and the Terminal tab, and its list collapses to a rail. An automatic open by a Thread reaction does not take keyboard focus.
_Avoid_: inbox, panel, dashboard

**Thread turns**:
The device-wide setting (`off`, `notable`, `every`) by which a Thread update gives the main character a signals turn.

**Thread reactions**:
The device-wide switch `yui.thread-reactions`, on by default, and the client-side body reaction it governs: on a Threads-chip tap, on the chip's waiting count reaching its threshold, or on one Thread waiting out its threshold, the main character says a filler line if the Threads window is closed or covered (a tap says none), sits on the Threads window, and shows an expression. The reaction itself gives no Turn; when it finishes, it sends every buffered Thread turn it holds as one turn.
_Avoid_: notification, alert, Thread turn (a Thread turn reaches the brain)

**Reaction thresholds**:
The device-wide setting `yui.thread-reaction-thresholds`: the waiting count (Off, 2, 3 or 5, default 3) and the wait in minutes (Off, 5, 10 or 30, default 10) at which a Thread reaction starts without a chip tap.
_Avoid_: trigger (a Trigger is a turn's cause), summon

**Threads chip**:
The pill in the main window's chip column that counts waiting Threads and Terminal Access requests; tapping it opens the Threads window and starts a Thread reaction; it hides while that window is open.
_Avoid_: badge, notification pill

### Terminal

**Terminal**:
A shell YUI runs in a PTY, shown in the Threads window's Terminal tab, owned by the user or by the preset that opened it.
_Avoid_: shell window, console, task space

**Terminal access**:
One preset's right to read and write one Terminal, given by the user's Allow and ended by Take back.
_Avoid_: permission, grant, control

**Access request**:
A preset's pending read or write on a Terminal it has no access to, its first read, write or edit under a folder it has no access to, or a command it has no Command allowance for, shown as the Ask card in the Ask window. It ends with the user's answer, a timeout, a stopped turn, a closed window, Start fresh or Take back all.
_Avoid_: prompt, approval dialog

### Local files

**Folder access**:
One preset's session right in one folder, at one of two levels: `Read` (which a sent drop adds as `Read (dropped)`) or `Read & edit`. The user's Allow on an Access request gives it, and Take back, Take back all, Start fresh or quitting the app ends it.
_Avoid_: grant, permission

**Read & edit**:
Folder access's edit level: the right to read, write and edit files under one folder for the session. The user's Allow on a write or edit request gives it, and approving it supersedes the narrower `Read` and `Read (dropped)` rows inside the folder.
_Avoid_: write access, full access

**Command allowance**:
One preset's session right to run one exact command in one folder without the Ask. The user's Allow this command here for this session answer on the command Ask card gives it; a later call matches only the exact command and canonical folder, with no prefix, regex or shell parsing. Take back, Take back all, Start fresh or quitting the app ends it, and Settings › Permissions lists it under Local files and commands.
_Avoid_: exec grant, command permission

**All commands**:
One preset's session right to run any `yui_exec` command in any folder without the Ask, held in Rust memory only and never stored. It turns on only from the command Ask card behind its warning step (releasing that preset's other waiting `yui_exec` Asks), while other characters still ask and file tools still ask per folder. Turn off on her status label, Take back or Take back all in Settings › Permissions, Start fresh or quitting YUI ends it; Turn off and Take back leave any running command running and make the next call ask again.
_Avoid_: YOLO mode, unrestricted shell, auto-approve all

**Run once**:
The command Ask card's answer that runs the held command once and stores nothing. It is bound to that request and redeemed only by the tool's retry.

**Dropped item**:
A file or folder the user dropped onto a character window. Rust holds it behind an opaque token until the user sends the turn, and a drop the user never sends is discarded.
_Avoid_: attachment (before it is sent), upload

**Attached file**:
A dropped item that a sent turn made readable, named in that turn's `files attached:` block. Its read grant lasts for the session as a `Read (dropped)` row.
_Avoid_: upload, attachment (for the readable item)

### Surfaces & periphery

**Surface**:
A floating piece of chrome the character speaks or listens through (speech bubble, status label, text input) that appears only when it has something to show, then recedes.
_Avoid_: widget, overlay, panel

**Tool panel**:
One of the stylized 3D panels in her scene that stand for a kind of tool call: a web page (`web`), a terminal (`terminal`) or a file explorer (`files`). They orbit her waist while a turn uses tools, and she pulls the newest kind's panel in front, taps it while she holds it, and turns puzzled when a call fails or runs long. She keeps holding it while she speaks, and puts it back when the turn ends. A tool panel is not a Surface.
_Avoid_: tool window, tool card

**Puzzled reaction**:
The staging at a tool panel when a call of the held kind fails or runs 10 s: she loops through two taps, a head tilt, quick fingertip pokes and folded arms, with a question mark beside her head in the tilt beats and her face picked between curious and thinking. When the next call of that kind succeeds she leaves at the end of the beat she is in, through a solved clip, with a light bulb beside her head and a satisfied face. It is client staging of the tool state, and an Express cue wins; a left-handed character plays it mirrored.
_Avoid_: confused loop, error reaction, thinking loop

**Bubble display**:
The device-wide setting (`yui.bubble-display`, `bubble.display` in `yui_run`) on Settings › Listening and bubble with three modes: **Recede** (default: holds after speech, then recedes to the Backlog pill), **Keep until dismissed** (holds until closed), and **Voice only** (hides the character window's reply bubble while voice speaks aloud, revealing it when no voice is available, audio fails or never plays, or the reply carries an action, a link, a code block or a table; the message and unified windows treat Voice only as Recede).
_Avoid_: bubble persist, keep bubble, silent bubble

**Status label**:
The small rounded strip at the top of the character window whose icons and short text show that screen watch is on (a still eye icon), that the screen is being captured, that she is listening, which tool the backend runs, or that she is resting. Its tool segment yields while tool panels show, and keeps its state to return the moment they leave. Its Rest segment reads "Resting · until 08:00", "Resting" with no end, "Focus · 18 min left" or "Quiet · until 12:00".
_Avoid_: status bar, tell bar, status pill

**Unified chat window**:
The window `unified` that shows every open preset's lines one at a time in one dialogue box and routes the user's typed and spoken messages to the open presets. It shows while the Unified chat switch is on, two or more presets are open and a window can exist; while it shows it is the only chat path: no pet window shows its own bubble or input for chat, and every separate message window is hidden. Its own × turns the switch off.
_Avoid_: group chat, merged chat, lobby, multi chat

**Mention**:
The user's pick of a recipient in the unified chat window: a cast chip carrying one preset id, or everyone: the everyone chip, or `@everyone` (aliased by `@here` and `@all`). A leading typed `@name` that matches an open preset's name, or `@everyone`, routes like a pick; any other typed `@` is plain text. The names `everyone`, `here` and `all` are reserved, so no preset is created or renamed to one.
_Avoid_: tag, call-out, ping

**Cast chip**:
The unified chat window's chip for one open preset in its head row, the recipient picker: the preset's face, its name and a dot for its line — talk while its line holds the box, think while its turn runs or its line waits for the box, else idle. The cast chips and the everyone chip after them are one radio group; a click picks the chip's recipient. The checked chip is the counted pick, else the preset a typed leading `@name` resolves to, else, while a send runs, that send's recipient, else the last speaker, else main's preset, else the first open preset.
_Avoid_: avatar pill, presence badge, recipient chip

**Character menu**:
The pill menu around her, opened by a right-click on her in the pet window and drawn in the Character menu window: two columns of pills beside her, where a Rest, Body, Voice, Pace or More pill replaces its column in place with its own list; Rest's list takes the right column, and while a Rest or Focus runs it opens with a status row.
_Avoid_: context menu, radial menu, pie menu, ring menu

**Quit take**:
Her performance when the user picks Quit in the Character menu and she can perform: she takes the Quit pill out of the menu and holds it until the user puts it back or confirms the quit.
_Avoid_: quit hug, quit resist

**Character menu window**:
The app's one window `character-menu`, created hidden at main's boot. When the Character menu opens, it is shown with keyboard focus beside the right-clicked character, lets clicks outside its pills through, and is hidden on close.
_Avoid_: menu overlay, popup window

**Status row**:
The first row of the Rest list while a Rest or Focus runs, before End now: it names the running choice and its end, as "Resting until 08:00", "Resting", or "Focus · 18 min left". It is not a button, and the keyboard passes it by. Distinct from the Status label, which sits at the top of the character window.
_Avoid_: status label (for the list row), header

**Settings stage**:
The stage area on the left of the settings window. The character visits it and is attached to the window as a native child. It holds her name, her state and a caption of what she is doing.
_Avoid_: stage window, stage panel, dock

**Stage spot**:
The area at the top of the Settings stage where her window sits while she is on the stage; its bottom edge is the stage foot's top line, where her feet stand.
_Avoid_: stage rect, dock rect, stage slot

**Aside**:
A line the client speaks in the character's voice outside a turn's utterance: filler, a failure apology, the card's greeting. While the unified chat window shows, an aside goes there with the character's lines; an app notice (the first-run hint, a hotkey failure) stays on the character's own bubble.
_Avoid_: client line, system line

**Break-off**:
She pauses her own speech at the end of the sentence playing to say an aside, then picks it up again. An Ask card that arrives while she speaks starts one: her **interjection line** (filler `ask_allow_interject` or `ask_choose_interject`) asks for the answer, and once no card waits her **resume line** (filler `resume`) leads back into the rest of her speech, whose interrupted line her speech bubble shows again. Stop, a new turn or barge-in ends it with no resume line. The voice lock stays hers while she waits.
_Avoid_: pause, interruption

**Signals**:
A burst of events from an external producer POSTed to the `/signals` ingress, sent by a YUI-hosted MCP server, or derived from a Thread update, flushed as one turn.

**Delivery class**:
How urgent a signal group is, chosen by the producer: `urgent` (handle now) or `batched` (can wait and go out together). The client routes by it and shows it as the dot and class of a source line; it never changes the wire value.
_Avoid_: tier, urgency, priority

**Signal chip**:
The pill beside the avatar for one signal group, with a details sheet on tap and a cross to dismiss; in memory only.

### Plugins and tools

**Plugin**:
The install unit YUI runs: one folder with a `.claude-plugin/plugin.json` manifest and the components it bundles, installed by YUI from the Catalog (browser), added from a folder, or written by a character's agent through `yui.plugins.add` into the app data's `plugins/agent/`. Alone, the word means only this; a Tauri plugin, a Hermes plugin, and a Coding-agent plugin are named with their ecosystem.
_Avoid_: mod, add-on, extension

**Coding-agent plugin**:
A Claude Code or Codex plugin in `coding-agents/`, installed from the Marketplace (yui-notify, yui-dev). YUI never runs it.

**Marketplace**:
The list of Coding-agent plugins in `.claude-plugin/marketplace.json` at the repository root, named `yui`.
_Avoid_: registry, index

**Catalog**:
`plugins/catalog.json` on main, the list of plugins YUI installs: official plugins with a release asset and sha256 per platform, and community plugins by their GitHub repo.
_Avoid_: registry, store, index

**MCP server**:
A standalone process that offers tools over MCP (a plugin's `.mcp.json` server). Not part of the app runtime: the backend agent or the MCP host runs it as its own process.
_Avoid_: Mod

**Backend-attached**:
How an MCP server reaches the brain through the backend agent's own MCP configuration, outside YUI.

**YUI-hosted**:
How an MCP server runs when YUI starts it as its own child process through the MCP host, which publishes the server's tools in the host's snapshot. Pairs with Backend-attached.

**MCP host**:
The part of the Rust shell that runs YUI-hosted MCP servers (`src-tauri/src/mcp_host/`). Its Tauri commands carry the prefix `plugin_host_` and its snapshot event the prefix `plugin-host-`.
_Avoid_: plugin manager, runtime

**Plugin tool**:
A tool one of a plugin's MCP servers declares, published in the MCP host's snapshot while the plugin is enabled and run by `yui.plugins.call` in `yui_run`. Not a Client tool.
_Avoid_: MCP tool, plugin function

**Skill**:
A `SKILL.md` that an agent reads for one workflow (yui-daily-briefing, yui-wake-character).
_Avoid_: recipe, prompt pack

**Hook**:
A handler a host runs on one of its own events, such as yui-notify's `Stop` hook in a coding agent.
_Avoid_: trigger (a Trigger is a turn's cause)

**Integration**:
Wiring for one backend agent, kept under `integrations/<agent>/` (the Hermes platform plugin, the OpenClaw channel plugin).
_Avoid_: adapter, connector

**Client tool**:
A tool the client runs itself and declares to the backend: generate_express, body_action, rate_relation, set_mood, address_character, yui_look_screen, yui_run, yui_read_file, yui_write_file, yui_edit_file, yui_search_files and yui_exec.
_Avoid_: in-app tool, local tool

**yui API**:
What a `yui_run` script reaches: settings, state, info, guide, terminal and plugins in every Tauri pet window; look and threads in main. A yui call is one call a script makes into it.
_Avoid_: SDK, bridge

**Image handle**:
An `{ image: n }` value a yui call returns in place of an image; the `yui_run` result attaches the image only when the script's returned value holds its handle.
_Avoid_: image reference, image id

**Producer**:
An outside program that posts signals to `/signals` (a scheduled script or a webhook) or conversations to `/threads` (yui-notify's coding-agent hooks), or a plugin's MCP server that sends the signals notification.
_Avoid_: sender, emitter

### Configuration

**Tunable**:
A numeric or enum knob the client reads at boot (peek distances, jump gravity, gaze curve, attachment caps). Its one home is `configs/*.json`; the validator requires the section and the consuming module reads the validated value.
_Avoid_: default constant, fallback value, code-side default

**Preset**:
A named bundle of per-character client state: the backend connection and chat id, the card, the TTS voice, the TTS parameter values, the conversation history, the VRM selection, the camera zoom and orbit, and the filler phrases. One preset is active at a time; the built-in default preset keeps the unprefixed storage keys. In the user-facing UI, settings copy, and labels, YUI calls a preset a **character** (displaying an unnamed built-in `default` preset by its card name, or "Unnamed character" when blank); everything else is device-wide and shared by every preset.
_Avoid_: profile, character (in code and architecture docs — user-facing UI calls a preset a character)

**Preset file**:
A `.yui` zip that carries one preset to another machine: a manifest, the card, and, when present, the thumbnail with its crop, the VRM (a bundled one by id, a user one unless its license forbids redistribution), and the voice's reference clip. Import always creates a new preset. Keys, connection settings, history and relations never go in. User-facing UI calls it a **character file (`.yui`)**.
_Avoid_: character bundle, bundle, character file (in code and architecture docs — user-facing UI calls it a character file)

**Card**:
The persona text of a preset in Tavern Card V2 shape. Sent as the first system message on Chat Completions. Never sent on WebSocket. In settings UI, renaming a character or saving its card name keeps `card.name` and the preset name synced so each character has one visible name.
_Avoid_: character card (as a YUI term), profile, persona file

**Pronunciation list**:
The `word=reading` lines on the Listening and bubble page that change how her voice says a word, never the bubble text; device-wide, they are `surface=reading` pairs the client applies to the text it sends to the TTS service.
_Avoid_: lexicon, user dictionary, reading dictionary

**Greeting**:
The card's `first_mes` or one of its `alternate_greetings`, performed by the client after a session reset, once at the first boot of a preset a card import created, and once when the Connection page connects an agent or the General page's Replay runs, on an empty session, and recorded as an assistant entry. A preset on WebSocket, or with Send card off, has no card to greet from and performs none.
_Avoid_: first message, opener

**Default voice**:
The Fish Audio voice that the Voice page's Voice server section adds to the voice list and selects for the app language, from `tts_default_voices` in `configs/endpoints.json`. Picked once, when voice is turned on; a later language change keeps it. Not `tts_speaker`, the configured voice the client starts with until another is picked.
_Avoid_: starter voice, fallback voice

**Voice server**:
The TTS server a character speaks through, set in the Voice page's top section. Not set, the section holds an optional Fish Audio key, confirmed by a voice list read, that turns on voice with the Default voice; set, it shows the server's name with Change over its server line, and "Set it by hand" holds the TTS fields. It works before a chat server is connected.
_Avoid_: voice step

**Setup prompt**:
The text Copy prompt puts on the clipboard for the user's agent. It names the agent's setup skill at the app's version, and for Hermes Agent it also carries the port.

**First conversation**:
The flow after the Connection page connects, by any path: the pet window performs the Greeting where the preset has one, opens the input, and shows the controls hint with Hear the controls and Hear what she can do. General › Help's Replay reruns it: the greeting only on an empty session, then the input and the hint whatever its seen flag says. Connect and Replay do nothing while a turn or speech is live.
_Avoid_: onboarding, wizard

**Task space**:
An ego lite tab workspace the `browser` plugin works in, named `yui-<presetId>`: one per preset, so one per pet window. It outlives a call, the plugin being disabled, the window, and the app. The user closes it in ego lite, and ego lite closes it after 30 idle minutes. ego lite's "YUI" browser profile is where those spaces run, and it is not a Preset.
_Avoid_: tab group, browser session

**Pet window**:
The transparent always-on-top window the character stands in, with her speech bubble and text input beneath her while docked; user-facing UI calls it the **character window**, and calls `main`'s window the **main window** or **main character window**. `main` is the first one; each Bound pet window is another. The message window is its popped-out bubble and input, and the unified chat window replaces its chat while shown.
_Avoid_: character window (in code and docs), avatar window, main window (for a bound one)

**Bound pet window**:
A pet window opened for one preset by label `pet-<id>` and URL query `preset=<id>`. Its per-preset keys resolve under that preset (`yui.<id>.*`; the built-in default keeps the unprefixed keys) and it keeps the preset while `main`, the window without the query, follows the active one. It opens its own settings window `settings-<id>` and message window `message-<id>`, which resolve the same preset's keys and close when it closes or its preset leaves the registry. `yui.windows` is the device-wide list of ids the user wants open, and each of the three windows holds its live key `yui.live-window.<label>` from boot until it closes; the registry refuses to remove or activate a preset while any of the three is live, and `main` clears keys whose window no longer exists at boot.
_Avoid_: secondary window, companion window, extra window, sub-window
