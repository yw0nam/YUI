# YUI

Embodied desktop-pet frontend (the body) for the selected backend agent (the brain): it renders a VRM character, fires candidate events at the backend, and performs whatever the backend sends back. Judgment lives in the backend, so the language here is about _firing_ (detecting, routing, ordering, naming a topic) and _performing_, never about writing what a character says. This glossary is the canonical vocabulary; issue titles, test names, and proposals use these terms.

## How terms are named

- A character's relation to the user, or to another character, is a relationship between two people. Its parts are named with the words people use about a relationship.
- Anything the user sees or feels is named with a plain word that a reader, a non-native English reader too, understands without the code. Measurement and engineering words (band, tier, slot, bucket) are not used for it.
- Each definition is one or two sentences that say, in plain words, what the term is as the user sees it. Rules, timings and exceptions stay in the code and in the document that owns the behaviour; a definition may end by naming that document.
- Internal implementation names that no user sees are outside this rule.
- A technical concept (a transport, a protocol, a config key or value, an API, a type) takes the term established products and specs use for the same thing, found by a web search before the term is added or renamed. Its entry cites the sources. A word the repo coins, or one that names a single property of the concept, is not used.

## Language

### Split of responsibility

**Body**:
YUI itself — VRM rendering, sensing, I/O surfaces, and the card it sends on Chat Completions. Holds no judgment.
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
The event that makes a turn a candidate, such as typed text, a voice segment, a physical poke, a schedule tick, or another open character's reply naming this character. Firing a trigger is not a decision to speak.
_Avoid_: intent, command, prompt

**Trigger headline**:
The one `trigger:` line of the client context that names what fired a turn. The backend reads it, so it is the words the backend sees.
_Avoid_: trigger line (for the bubble's line), headline

**Trigger line**:
The line in the bubble's quote slot that says why she spoke on a turn she started, such as a schedule cue's time and label or another character's name.
_Avoid_: reason, why line, trigger headline

**Handoff**:
An addressed turn whose sender passed the user's message on with `address_character` `handoff`; the receiver's trigger carries that message verbatim, and her reply answers the user.
_Avoid_: transfer, delegation, forward

**Guardrails**:
The gate a trigger passes on arrival and before it takes a turn's slot, a debounce then the rate limit. It answers whether to bother the brain, never what the brain should say.
_Avoid_: filter, policy, throttle

**Do-not-disturb**:
The device-wide hold a running Rest or Focus sets: it holds the triggers she fires herself, in every pet window, until it is off, while user input, gestures and addressed turns still pass. Step aside and the screen lock also hold her own turns, but they are not Do-not-disturb.
_Avoid_: quiet mode, mute

**Rest**:
The hold on her own turns that a user starts from the Character menu's Rest list or the tray's Rest item. It runs one Rest choice until that choice ends or the user stops it.
_Avoid_: snooze, pause

**Rest choice**:
One of six choices a Rest starts: For 1 hour, Until tonight (00:00), Until tomorrow morning (08:00), Until I turn it off, or one of the two Focus choices. The end of a choice is set when it starts.
_Avoid_: mode, option, setting

**Focus**:
A Rest choice of 25 or 50 minutes that the user works through: she keeps her own turns back, a Break follows, and while the user has her voice off for it her replies are written in the bubble instead of spoken. Focus is not keyboard focus, which is the window or control that takes typed input.
_Avoid_: focus mode, pomodoro, session

**Break**:
The 5 or 10 minutes after a Focus in which she talks again; at its end she asks once about another Focus. It holds none of her turns, so it is not a Rest.
_Avoid_: rest, pause, cooldown

**Waiting list**:
The dispatcher's one ranked list of self-started candidates that cannot speak now, because a hold, a running turn or the rate limit keeps them back. Signal groups wait in their own buffers, not in this list.
_Avoid_: queue, backlog, pending list

**Candidate record**:
The one line a pet window writes to the turn-record file for each self-started candidate when it ends, with its kind, label, due time, holds and outcome. `yui.waiting.ended` reads them.
_Avoid_: skip record

**Waited turn**:
The turn a free slot sends for several waiting entries (the bundle): its trigger is the top-ranked entry, and the others ride with it as waited items.
_Avoid_: batch, catch-up turn

**Active hours**:
A character's list of spans, each with a start time, an end time and a pace (More, Normal, Less or Off) that sets how often she speaks up on her own in that pet window. The card's `extensions.yui.active_hours` is the default, and the **Active hours** row on **Talk first** edits the spans per character.
_Avoid_: band, level, schedule, quiet hours

**Quiet**:
The text the status label and the Rest pill show while an Active hours `off` span covers the current time, with its end. The span holds her own turns as a Rest does, but it is not a Rest.
_Avoid_: quiet hours, quiet mode, Rest (for a span)

**Base pace**:
The device-wide pace (Less, Normal or More; stored `low`, `normal` or `high`, default Normal) set by "How often she speaks up" at the top of **Talk first**. Every pet window multiplies it by its character's span pace, so it scales the proactive gap and the idle cue minutes the same way a span does.

**Proactive gap**:
The wait in one character's pet window after any of her turns starts, before a proactive source may speak up on her own. Shown as "Wait after a conversation" under Advanced on **Talk first**.
_Avoid_: quiet gap, pacer gap, global gap

**Chain cap**:
The most addressed turns one window answers in a row without a user turn in between, set by `addressed_chain_max` in configs/guardrails.json.
_Avoid_: ping-pong cap, chain limit, addressed limit

**Tier**:
How a trigger is routed. Tier 1 is performed locally with no backend call; tier 2 becomes a turn.

**Trigger cue**:
Metadata about a schedule/proactive firing source (label, user-authored context, timing), forwarded client→brain. Includes built-in touch/gesture cues.
_Avoid_: bare "cue"

**Express cue**:
The one-way `generate_express` instruction from brain to client, carried apart from the speech text: an emotion with an optional strength, a motion and a voice direction. It is a beat for one sentence of speech, applied when that sentence starts playing, while a Mood lasts between turns.
_Avoid_: bare "cue", expression command, tag, control token

**Voice direction**:
Per-sentence direction for the TTS voice, in the shape the active TTS provider declares: the `voice` object of an Express cue, or the adapter's own voice for a filler line's emotion.
_Avoid_: voice tag, caption, emotion text

**Voice schema**:
The JSON Schema subset in which a TTS provider adapter declares its voice direction; published as `voice_schema` with its `voice_spec_id`.

**Instant reply**:
Her spoken reaction the moment the user touches or moves her (head pat, drag-held, window-sit, peek, drop, touch), puts the Quit pill back during a Quit take, or she kicks the Settings window aside: she answers at once, with no thinking filler first.
_Avoid_: reflex turn, reflex gesture, reflex cue

**Client context**:
The per-turn block of plain-text `key: value` lines with the environment and trigger state the client injects ahead of the utterance, inside a bare `<observation>` tag with no header line. Its `<observation>` tag and the `reacted:` line take the environment-observation name used by Farama Gymnasium `Env.step` and OpenHands `ObservationEvent`.
_Avoid_: background marker, header line, client_context block

Sources (read 2026-12-19): Farama Gymnasium `Env.step` returns a tuple whose first element is the observation (https://gymnasium.farama.org/api/env/); OpenHands SDK `ObservationEvent` names what an agent observes (https://docs.openhands.dev/sdk/arch/events).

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
The character's current physical state: `standing`, `sitting`, `peeking`, `dragging`, `walking`, `climbing`, or `falling`. A sit in the Armchair is `sitting` too. Sent to the brain as context on the `body:` line.
_Avoid_: state, pose, stance

**Armchair**:
The chair she sits in on the floor during a Focus. While she sits in it, her `sitting` posture names it on the `body:` line (`docs/reference/client-context.md`).

**Perch**:
The character resting on a foreign window's edge or the Threads window's; the supporting window is reported as `perched_on`.

**Grounded motion**:
A motion whose clip keeps the character standing on the floor. While one plays, the renderer moves the whole model up or down so its lowest sole sits on the floor.
_Avoid_: floor motion, standing motion

**Custom motion**:
A `.vrma` clip the user added from Settings › Character › Advanced › Motion files: a motion id of its own that plays once, and that every character can use in place of a built-in clip, in a rotation, or as a cue.
_Avoid_: user clip, imported motion, my motion

**Co-speech gesture**:
A body motion the client plays at random while she speaks a sentence for which the agent chose no motion.

**Ambient (Tier 1)**:
Backend-independent idle life: blink, small eye movements, sway, breath, look-around, and a head accent when a sentence starts. It runs always; under reduced motion only the blink stays.

**Attention**:
The gaze she holds on the user while a conversation phase lasts, in place of following the cursor. The phases are `composing` (the user types), `listening` (the user speaks), `waiting` (a reply is being prepared) and `speaking` (she speaks).
_Avoid_: gaze mode, focus

**Look-away**:
The Playful reaction in which she turns her eyes, head and neck away for a moment from a cursor near her face or upper body, while her Mood is `angry` or `embarrassed` or her Closeness is `distant`.
_Avoid_: dodge, flinch, look-around, swat

**Window push**:
The Playful reaction in which she pushes one of YUI's own windows (Settings or Threads) aside with her hands, or kicks it while her Mood is `angry`. She kicks Settings aside when it opens while she is angry; at idle, from the floor, she pushes or kicks a window, and with **Push other apps' windows** on it may be another app's window.
_Avoid_: shove, knock, bump, nudge

**Filler**:
A short client-side utterance from a pool, covering the silence between a firing and the brain's first speech, or announcing a Thread reaction or her Ask window opening. It is stagecraft, not thinking, and never influences what the brain says.
_Avoid_: thinking, placeholder, stall

**Settings visit**:
Her travel from her desktop spot onto the Settings stage when the settings window opens, and back home when it closes, with an entry from an Entry set. Its stage peek pin holds no Posture and is not a Perch. While her Mood is `angry`, a fresh open stays on her desktop and goes to the Window push instead.
_Avoid_: summon, follow, come-along

**Entry set**:
The kind of entrance she makes on the Settings stage, set by her Mood in force, or neutral when none is in force. Its emotions and clips are listed under `stage.entry_sets` in `configs/avatar.json`.
_Avoid_: entry type, entry family

**Step aside**:
She leaves the screen: every open character window and its floating companions hide where they stand, her rendering, movement and speech stop, and her self-started turns wait until **Resume** brings her back where she was. It is not Do-not-disturb, and the screen lock is a separate hold that suspends her without hiding her.
_Avoid_: hide, minimize, away mode, pause

**Push to talk**:
Holding a shortcut in any app, speaking, and letting go sends what was said as the user's message. While **Listen on the mic** is on it sends the message instead, and the hold only interrupts her. The shortcut is one setting for the device, on Settings › Voice, under When I speak.
_Avoid_: PTT, hold to talk, walkie-talkie mode

Sources (read 2026-12-20): Wispr Flow "Customize keyboard and mouse shortcuts" (https://docs.wisprflow.ai/articles/2612050838-supported-unsupported-keyboard-hotkey-shortcuts); Superwhisper shortcut settings (https://superwhisper.com/docs/get-started/settings-shortcuts.md).

**Click-through**:
Her window ignores the mouse, so clicks reach the app behind her; it is kept per character window across a restart. While it is on, the way to type is the summon hotkey, which shows and focuses her window.
_Avoid_: passthrough, ghost mode, mouse-through

**Dominant hand**:
The per-character setting on Settings › Character › Advanced › Dominant hand, Right (default) or Left, that picks the hand she works tool panels with. A left-handed character plays her tool clips mirrored and lays the panels out reflected left to right.
_Avoid_: handedness, main hand

**Entrance**:
At app launch only, the unbound main character's first appearance: she climbs up from the bottom edge of the monitor her window sits on and lands on the floor line at her horizontal spot. It fires no trigger.
_Avoid_: launch animation, intro, climb-in, peek-in

**Start at login**:
The system starts YUI when the user logs in to the computer. The system holds the state, and the switch on Settings › General shows what it reports. On Windows the label is "Start at sign-in".
_Avoid_: autostart, launch on startup, run at boot

Sources (read 2026-12-22): Apple Mac User Guide "Open items automatically when you log in" (https://support.apple.com/guide/mac-help/mh15189/mac); Zight "How to launch the application at login" (https://support.zight.com/hc/en-us/articles/5848692179479-How-to-launch-the-application-at-login).

### Relations

**Relation**:
How a character feels about the user, or about another character, as it grows or sours over time. The client keeps it as one number, the user sees it as an Attitude, and the brain moves it with the `rate_relation` tool.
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
The emotion one character stays in between turns: one of six emotions with a strength and a one-line reason, set only by the backend through the `set_mood` client tool. It fades by itself over time.
_Avoid_: feeling state, emotion state, vibe

**Together**:
The day she and the user first met, written once per character, with the calendar days counted from it (that day is day 1). It is not `last together`, the local time of her last recorded presence, nor the **Characters with you** group on the Character tab.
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
An agent's pending change to settings that needs the user's Allow, shown on its own card in the Ask window. Unlike an Ask, the client raises it, not the WebSocket transport.
_Avoid_: permission prompt, approval dialog, access request

**Plugin request**:
An agent's pending add, update or removal of a plugin that needs the user's Allow, shown on its own card in the Ask window. Like a Settings request, the client raises it, not the WebSocket transport.
_Avoid_: plugin prompt, install dialog, plugin approval

**Ask window**:
A character's own window beside her pet window that shows the cards waiting for the user's answer — her Asks, Settings requests, Plugin requests and Access requests — one at a time, with a pager.
_Avoid_: request window, Ask slot, prompt window

**Ask chip**:
The pill above a pet window's input while any card waits. It opens her Ask window, shows the nearest deadline once Later hides the window, and offers a retry when the open failed.
_Avoid_: pending chip, request chip

**Artifact window**:
A character's own read-only, zero-privilege companion window beside her pet window that renders Markdown, code, plain text, or an HTML report from `show_artifact`. It never steals focus on open and holds one in-memory artifact at a time.
_Avoid_: canvas panel, sidecar viewer, preview dialog

**Artifact chip**:
The in-memory pill above a pet window's input after the user closes an Artifact window. It reopens the latest artifact locally with no backend call, or clears on dismiss or session reset.
_Avoid_: recent sheet badge, history pill

**Letter**:
What a character writes to the user about one thing she wants to do, kept on this computer. An **open letter** belongs to a want she still holds, at most three at once; a **past letter** belongs to one she closed. The user can **throw away** either.
_Avoid_: note, message, notification

**Letters window**:
A character's own window beside her pet window that shows one letter at a time and lists her past letters.
_Avoid_: letter card, inbox, mailbox

**Letter mark**:
The small envelope drawn at a character's side while one of her open letters is unread. It opens the Letters window.
_Avoid_: envelope, badge, letter chip

**Own time**:
The regular time a backend agent sets for a character to follow what she wants to do. The Things to do row that asks for it reads Free time.
_Avoid_: idle time, hobby mode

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
The window `threads` where the user reads Threads and works in Terminals, on its Threads tab and its Terminal tab. It grows out of the Threads chip, or opens from the tray's Terminal item and the Character menu's Threads and Terminal items.
_Avoid_: inbox, panel, dashboard

**Thread turns**:
The device-wide setting (`off`, `notable`, `every`) by which a Thread update gives the main character a signals turn. Such a group goes out as any news does: a labelled batched group asks the news timing question while noticing takes over.

**Thread reactions**:
The device-wide switch `yui.thread-reactions`, on by default, and the client-side body reaction it governs: on a Threads-chip tap, or when Threads have waited past a threshold, the main character sits on the Threads window and shows an expression. The reaction itself gives no Turn; its rules are in `docs/reference/threads.md`.
_Avoid_: notification, alert, Thread turn (a Thread turn reaches the brain)

**Reaction thresholds**:
The device-wide setting `yui.thread-reaction-thresholds`: the waiting count (Off, 2, 3 or 5, default 3) and the wait in minutes (Off, 5, 10 or 30, default 10) at which a Thread reaction starts without a chip tap.
_Avoid_: trigger (a Trigger is a turn's cause), summon

**Threads chip**:
The pill in the main window's chip column that counts waiting Threads and Terminal Access requests; tapping it opens the Threads window and starts a Thread reaction; it hides while that window is open.
_Avoid_: badge, notification pill

### Noticing

**Activity record**:
The encrypted list of the front windows (time, app and title) and the idle periods on this computer, kept 14 days. Its rules are in `docs/reference/activity-record.md`.
_Avoid_: witness log, history, screen log

**Decision model**:
The vendor's model that answers yes-or-no questions with probabilities and writes no text. Sources: Google's Gemini Decision 2 (https://aistudio.google.com/docs/models/gemini-decision-2, read 2026-12-23) and Alibaba Cloud's decision-model API (https://www.alibabacloud.com/help/en/model-studio/decision-model-api, read 2026-12-23).
_Avoid_: classifier, judge, router

**Moment**:
A change that may ask the decision model: a window that has held for 20 seconds, or the user's return after 5 minutes away.
_Avoid_: event, trigger

**Speaking reason**:
One row of a character's list that says when she may speak first, and when she may not. A reason with timing `break` waits for a lull in the work.
_Avoid_: reason (alone), trigger line, rule

**Noticing**:
The feature as a whole: she speaks first when what you are doing meets one of her speaking reasons, as the decision model judges it.
_Avoid_: screen watch, screen log, spying

### Terminal

**Terminal**:
A shell YUI runs in a PTY, shown in the Threads window's Terminal tab, owned by the user or by the preset that opened it.
_Avoid_: shell window, console, task space

**Terminal access**:
One preset's right to read and write one Terminal, given by the user's Allow and ended by Take back.
_Avoid_: permission, grant, control

**Access request**:
A preset's pending request for access to a Terminal or a folder it has no access to, or to run a command it has no Command allowance for, shown as the Ask card in the Ask window until it ends. Its triggers and answers are in `docs/reference/client-tools.md`.
_Avoid_: prompt, approval dialog

### Local files

**Folder access**:
One preset's session right in one folder, at one of two levels: `Read` (which a sent drop adds as `Read (dropped)`) or `Read & edit`. The user's Allow on an Access request gives it, and Take back, Take back all, Start fresh or quitting the app ends it.
_Avoid_: grant, permission

**Read & edit**:
Folder access's edit level: the right to read, write and edit files under one folder for the session. The user's Allow on a write or edit request gives it, and approving it supersedes the narrower `Read` and `Read (dropped)` rows inside the folder.
_Avoid_: write access, full access

**Command allowance**:
One preset's session right to run one exact command in one folder without the Ask, given by the Don't ask again for this command answer on the command Ask card. Its matching and ending rules are in `docs/reference/client-tools.md`.
_Avoid_: exec grant, command permission

**All commands**:
One preset's session right to run any `yui_exec` command in any folder without the Ask, held in Rust memory only and never stored. The command Ask card's warning step turns it on, and its ending and status rules are in `docs/reference/client-tools.md`.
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
One of the stylized 3D panels in her scene that stand for a kind of tool call: a web page (`web`), a terminal (`terminal`) or a file explorer (`files`). A tool panel is not a Surface.
_Avoid_: tool window, tool card

**Puzzled reaction**:
Client staging at a tool panel when a call of the held kind fails or runs 10 s: she loops through puzzled poses until the next call of that kind succeeds, then leaves through a solved clip with the question mark and light bulb Reaction marks. Its loop and clips are described in `docs/agent-guide/design/tool-panels.md`.
_Avoid_: confused loop, error reaction, thinking loop

**Reaction mark**:
A small manpu-derived symbol beside her head or cheek when the feeling in her speech changes, when you touch her, during a Look-away, during a Window push (`anger` on a kick, `sweat` on a push), as she dozes and wakes in the armchair, or during the Puzzled reaction (the question mark and light bulb are members).
_Avoid_: emote, emoji, sticker, effect

**Mouth tape**:
An X of tape on her mouth while her voice cannot speak. When it shows is in `docs/agent-guide/design/mouth-tape.md`.
_Avoid_: gag, mask, mute mark

**Paper look**:
The look her speech bubble wears for a line that began while the Mouth tape was on her mouth: a left-bound ruled sheet in place of the cloud. A line keeps the look it began in. How it is drawn is in `docs/agent-guide/design/speech-bubble.md`.
_Avoid_: note bubble, memo bubble, written mode

**Notepad**:
The small pad she holds in both hands while a reply she began with her mouth taped is on her bubble; it carries scribbles, never her words. Its rule is in `docs/agent-guide/design/notepad.md`.
_Avoid_: speech note, memo, sign

**Bubble display**:
The device-wide setting (`yui.bubble-display`, `bubble.display` in `yui_run`) in the **Bubble** row on Settings › Movement that picks how her reply bubble behaves: **Recede** (default), **Keep until dismissed** or **Voice only**. What each does is in `docs/agent-guide/design/speech-bubble.md`.
_Avoid_: bubble persist, keep bubble, silent bubble

**Status label**:
The small rounded strip at the top of the character window whose icons and short text show the state she is in: screen watch, screen capture, listening, the running tool or resting. Its design is in `docs/agent-guide/design/status-label.md`.
_Avoid_: status bar, tell bar, status pill

**Things to do**:
The short list beside the text input that starts one of four things: Focus together, a morning briefing, a reminder 5 min before a meeting, or Free time, which gives her own time. Its list stays beside the input; its layout and rules are in `docs/agent-guide/design/things-to-do.md`.
_Avoid_: task list, to-do list, quick actions

**Unified chat window**:
The window `unified` that shows every open preset's lines in one dialogue box and routes the user's typed and spoken messages to the open presets. While it shows, it is the only chat path.
_Avoid_: group chat, merged chat, lobby, multi chat

**Mention**:
The user's pick of a recipient in the unified chat window: a cast chip for one preset, or the everyone chip. A leading typed `@name` that matches an open preset, or `@everyone`, picks the same way.
_Avoid_: tag, call-out, ping

**Cast chip**:
The unified chat window's chip for one open preset in its cast row, the recipient picker, showing the preset's face and name, and a dot while its line runs. The cast chips and the everyone chip form one radio group.
_Avoid_: avatar pill, presence badge, recipient chip

**Character menu**:
The pill menu around her, opened by a right-click on her in the pet window and drawn in the Character menu window: two columns of pills beside her, six at the top level, where More replaces both columns with the rest of the pills, and a Rest, Body, Voice or Pace pill replaces the left column with its own list.
_Avoid_: context menu, radial menu, pie menu, ring menu

**Quit take**:
Her performance when the user picks Quit in the Character menu and she can perform: she takes the Quit pill out of the menu and holds it until the user puts it back or confirms the quit.
_Avoid_: quit hug, quit resist

**Character menu window**:
The app's one window `character-menu`, created hidden at main's boot. When the Character menu opens, it is shown with keyboard focus beside the right-clicked character, lets clicks outside its pills through, and is hidden on close.
_Avoid_: menu overlay, popup window

**Status row**:
The first row of the Rest list while a Rest, a Focus or a Break runs, naming it and its end; it is not a button. Distinct from the Status label, which sits at the top of the character window.
_Avoid_: status label (for the list row), header

**Settings stage**:
The stage area on the left of the settings window, where she visits and is attached to the window as a native child. It holds her name, her state and a caption of what she is doing.
_Avoid_: stage window, stage panel, dock

**Stage spot**:
The area at the top of the Settings stage where her window sits while she is on the stage; its bottom edge is the stage foot's top line, where her feet stand.
_Avoid_: stage rect, dock rect, stage slot

**Aside**:
A line the client speaks in the character's voice outside a turn's utterance: filler, a failure apology, the card's greeting. While the unified chat window shows, an aside goes there with the character's lines; an app notice (the first-run hint, a hotkey failure) stays on the character's own bubble.
_Avoid_: client line, system line

**Break-off**:
She stops her own speech at the end of the sentence playing to say an aside, then picks it up again. An Ask card that arrives while she speaks starts one.
_Avoid_: pause, interruption

**Lull**:
A quiet moment when she may bring up news that can wait: the user has been idle for a minute while present, has just come back after at least five minutes without input, or a Focus has ended. A change of the front window is not one; the rules are in `docs/reference/signals-ingress.md`.
_Avoid_: idle, break, batch interval

**Signals**:
A burst of events from an external producer POSTed to the `/signals` ingress, sent by a YUI-hosted MCP server, or derived from a Thread update, flushed as one turn.

**Delivery class**:
How urgent a signal group is, chosen by the producer: `urgent` (handle now) or `batched` (can wait and go out together). The client shows it as the dot and class of a source line and routes by it, unless the group is a Requested reminder; it never changes the wire value.
_Avoid_: tier, urgency, priority

**Requested reminder**:
A message the user asked to get at a set time, marked time-sensitive by the backend or producer that sends it. She says it during a Focus, a Rest and an Active hours `off` span, and its line stays on the speech bubble until the user presses Got it or another line of hers takes its place. The mark takes its name from Apple's `UNNotificationInterruptionLevel.timeSensitive`.
_Avoid_: alarm, notification, urgent signal

**Signal chip**:
The pill beside the avatar for one signal group, with a details sheet on tap and a cross to dismiss; in memory only.

### Plugins and tools

**Plugin**:
The install unit YUI runs: one folder with a `.claude-plugin/plugin.json` manifest and the components it bundles. Alone, the word means only this; a Tauri plugin, a Hermes plugin, and a Coding-agent plugin are named with their ecosystem.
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
A tool the client runs itself and declares to the backend: generate_express, body_action, rate_relation, set_mood, address_character, yui_look_screen, show_artifact, yui_run, yui_read_file, yui_write_file, yui_edit_file, yui_search_files and yui_exec.
_Avoid_: in-app tool, local tool

**yui API**:
What a `yui_run` script reaches: settings, state, info, guide, letters, terminal, plugins and waiting in every Tauri pet window, and activity while noticing is on; look and threads in main. A yui call is one call a script makes into it.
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
A named bundle of per-character client state: the backend connection, the card, the voice, the conversation history, the VRM, the camera and the filler phrases. One preset is active at a time and everything else is device-wide; the user-facing UI calls a preset a **character**.
_Avoid_: profile, character (in code and architecture docs — user-facing UI calls a preset a character)

**Preset file**:
A `.yui` zip that carries one preset to another machine; import always creates a new preset, and keys, connection settings, history and relations never go in. User-facing UI calls it a **character file (`.yui`)**.
_Avoid_: character bundle, bundle, character file (in code and architecture docs — user-facing UI calls it a character file)

**Portrait**:
The picture of a character's head rendered from her model, shown as her face while she has no photo.
_Avoid_: model face, generated avatar

**Card**:
The persona text of a preset, in Tavern Card V2 shape, sent as the first system message on Chat Completions and never on WebSocket.
_Avoid_: character card (as a YUI term), profile, persona file

**Pronunciation list**:
The `word=reading` lines in the **Pronunciation list** on the Voice tab that change how her voice says a word, never the bubble text; device-wide, they are `surface=reading` pairs the client applies to the text it sends to the TTS service.
_Avoid_: lexicon, user dictionary, reading dictionary

**Greeting**:
The card's `first_mes` or one of its `alternate_greetings`, performed by the client and recorded as an assistant entry. A preset on WebSocket, or with **Send personality to the agent** off, has no card to greet from and performs none.
_Avoid_: first message, opener

**Default voice**:
The Fish Audio voice that **Turn on voice** adds and selects for the app language, from `tts_default_voices` in `configs/endpoints.json`. Not `tts_speaker`, the configured voice the client starts with.
_Avoid_: starter voice, fallback voice

**Voice server**:
The TTS server a character speaks through, set in the **Voice server** row under Advanced on the Voice tab, which works before a chat server is connected. Its states are in `docs/agent-guide/design/connection-page.md`.
_Avoid_: voice step

**Setup prompt**:
The text Copy prompt puts on the clipboard for the user's agent. It names the agent's setup skill at the app's version, and for Hermes Agent it also carries the port.

**First conversation**:
The flow the pet window runs after the Connection tab connects: it performs the Greeting where the preset has one, then opens the input and shows the controls hint. General › Help › First conversation reruns it.
_Avoid_: onboarding, wizard

**Task space**:
An ego lite tab workspace the `browser` plugin works in, named `yui-<presetId>`, one per preset. ego lite's "YUI" browser profile is where those spaces run, and it is not a Preset.
_Avoid_: tab group, browser session

**Pet window**:
The transparent always-on-top window the character stands in, with her speech bubble and text input beneath her while docked; the message window is its popped-out bubble and input. `main` is the first one and each Bound pet window is another; user-facing UI calls it the **character window**, and `main`'s the **main window** or **main character window**.
_Avoid_: character window (in code and docs), avatar window, main window (for a bound one)

**Bound pet window**:
A pet window opened for one preset by label `pet-<id>` and URL query `preset=<id>`, which keeps that preset while `main` follows the active one. It opens its own settings window `settings-<id>` and message window `message-<id>`.
_Avoid_: secondary window, companion window, extra window, sub-window
