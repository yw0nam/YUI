# What's new

Releases are listed newest first, and older releases are on [GitHub Releases](https://github.com/yw0nam/YUI/releases).

## v0.7.0

### Highlights

#### Character and windows

- Right-click her to open the Character menu. It replaces the quick card, and its columns hold Talk, **Rest**, Settings, Body, Voice, Pace and More. The main window's menu also holds **Listen** ([Controls](controls.md)).
- **Rest** holds her own turns until it ends. Pick **For 1 hour**, **Until tonight**, **Until tomorrow morning**, **Until I turn it off**, **Focus 25 min** or **Focus 50 min**, and **End now** stops it. **Until tonight** is not offered from midnight to 8:00 ([Controls](controls.md)).
- When the settings window opens, she walks onto a stage on its left, and goes home when it closes. If you are dragging her as it opens, she stays on the desktop, and an angry character may stay and sulk ([Controls](controls.md)).
- Active hours set how often she speaks up first, span by span, and the Proactive page sets one base pace for every character ([Features](features.md#proactive-and-context), [Configuration](../reference/configuration.md#guardrails)).

#### Threads and plugins

- **Attach to chat** in the Threads window sends chosen Threads with your next message, and the backend reads each one by id ([Threads](../reference/threads.md#attach-to-chat)).
- Threads are read-only. Replies to outside conversations belong to the backend agent, so YUI keeps no answer path ([Threads](../reference/threads.md)).
- Thread reactions are on by default. When 3 Threads wait, or a Thread has waited 10 minutes, or you tap the Threads chip, she sits on the Threads window with a curious look and says a line when the window is closed or covered, except after your tap. The Proactive page turns it off or changes those thresholds ([Threads](../reference/threads.md#thread-reactions)).
- The official herdr plugin lets a character watch and answer coding agents in herdr panes, and the backend can type into them. Install it from the **Plugins** page. Use it instead of yui-notify for the same agents, since both would report the same session. On Windows it carries the tools only ([herdr](https://github.com/yw0nam/YUI/blob/main/plugins/herdr/README.md)).

#### Settings and backend

- The Connection page opens on a choice of agent: **OpenClaw**, **Hermes Agent** or **No agent yet**. Copy the agent's setup prompt and let the agent set up its side, then paste the gateway token (OpenClaw) or key (Hermes Agent) it gives you. The Hermes Agent key row names `hermes config get --raw platforms.yui.extra.key` ([Connect a backend](connect-a-backend.md)).
- Voice and Listening have their own pages. **Voice** holds the voice server, and **Listening and bubble** holds the STT server address, model and language, one setting for every character ([Voice](voice.md)).
- An agent's request to change settings shows as a card. One click allows or denies a single change. With several, check the ones to allow ([Client tools](../reference/client-tools.md#settings-request)).
- The backend reads and changes YUI through `yui_run`, which runs a short script against the `yui` API ([Client tools](../reference/client-tools.md#yui-run)). It asks a lot of the model's tool calling and coding, and weaker models lose results ([Model requirements](../reference/client-tools.md#model-requirements)).
- The `yui-control` skill under `skills/` tells the backend to call `help()` once per conversation before any YUI task ([yui-control](https://github.com/yw0nam/YUI/blob/main/skills/yui-control/SKILL.md)).
- A `.yui` preset file carries a preset's card, VRM and voice. Drop one on the settings window, or use **Import…** on the Persona page, and it becomes a new preset ([Cards](cards.md#preset-file)).
- The Responses and Chat Completions transports work against OpenClaw. The packaged v0.6.0 could not talk to OpenClaw ([Connect a backend](connect-a-backend.md)).

### Breaking changes

| Change | What you do |
| --- | --- |
| The coding-agent plugins move to `coding-agents/`, and the `yui-plugin` and `yui-wake-character` skills move into the `yui-dev` plugin ([#1909](https://github.com/yw0nam/YUI/pull/1909)). | Nothing, unless your Claude Code or Codex install uses the `plugins/yui-notify` path, or a raw URL under `skills/yui-plugin` or `skills/yui-wake-character`. Install `yui-notify` and `yui-dev` from the `yui` marketplace instead. |
| The `thread-producer` skill leaves yui-notify for `skills/thread-producer/`, and the backend agent runs it ([#2107](https://github.com/yw0nam/YUI/pull/2107)). | Nothing, unless you invoke `/yui-notify:thread-producer`. Install the skill from `skills/thread-producer` in your backend agent. |
| The factorio plugin and the rimworld-companion skill leave main ([#1910](https://github.com/yw0nam/YUI/pull/1910), [#1911](https://github.com/yw0nam/YUI/pull/1911)). | Nothing, unless you run one of them. Check out `archive/factorio` or `archive/rimworld-companion`. |
| The `sit_down` and `stand_up` motions and their clips are removed ([#1914](https://github.com/yw0nam/YUI/pull/1914)). Seat changes crossfade into `window_sit`. | Nothing, unless a custom `configs/motions.json` entry names `sit_down` or `stand_up`. Remove that entry. |
| The Hermes platform plugin needs Hermes Agent v0.23.2 or later ([#1960](https://github.com/yw0nam/YUI/pull/1960)). | Update Hermes Agent to v0.23.2 or later. Older versions lack `attempt_text_response`, which the plugin calls. |
| A v0.6.0 Hermes platform plugin does not handle the `tools` frame the client sends, and it waits 20 s for `yui_run` where the current plugin waits 125 s. The plugin runs from the same commit as the client, and its frames carry no version field ([install](https://github.com/yw0nam/YUI/blob/main/integrations/hermes/platform/yui/docs/install.md)). | Copy the plugin from the same commit as the app each time you update the app. |
| `min_gap_ms` and `quiet_after_turn_ms` leave `configs/screen.json` ([#2011](https://github.com/yw0nam/YUI/pull/2011)). | Nothing, unless you edited those keys: the keys are ignored; delete them. Set the wait after a conversation under **Advanced** on the Proactive page. |
| The speech-recognition (STT) server address, model and language are one setting for every character, and the per-character STT fields are removed with no migration ([#2178](https://github.com/yw0nam/YUI/pull/2178)). | Enter the STT server address, model and language once more on **Listening and bubble**. |
| Signal rows recorded before this build drop from the History page on load. The transcript is kept ([#2181](https://github.com/yw0nam/YUI/pull/2181)). | Nothing. |
| The herdr plugin 0.2.0 sends `done` as a batched signal and gives each pane one event id, and its label leads with the title ([#2181](https://github.com/yw0nam/YUI/pull/2181)). | Update herdr on the **Plugins** page. |
| The total hourly limit and its pause are removed. `tier2_max` and `urgent_max` remain ([#2068](https://github.com/yw0nam/YUI/pull/2068)). | Nothing, unless you set `overall_max` or `cooldown_ms` in `configs/guardrails.json`: the keys are ignored; delete them. A stored total limit is dropped on load. |
| The JSON card export, which v0.6.0 labels Export card, is replaced by **Export preset (.yui)** and **Export card only (PNG)…** ([#1939](https://github.com/yw0nam/YUI/pull/1939)). | Export a `.yui` file or a PNG card instead. A `.yui` file holds the card as `card.json`. |
| The client tools `look`, `yui_tool_describe`, `yui_tool_call` and `plugin_skill`, and the on-demand tools `threads_list`, `threads_search` and `terminal_*`, are removed. The backend reaches them through `yui_run` ([#2084](https://github.com/yw0nam/YUI/pull/2084), [#2148](https://github.com/yw0nam/YUI/pull/2148)). | Nothing, unless your backend calls those tools by name or reads the on-demand tool and plugin skill lines of the client context. Call `yui_run` and use the `yui` namespaces ([Client tools](../reference/client-tools.md#yui-run)). |
| yui-notify posts Threads without asks, and it no longer waits for an answer. Its `wait` settings and the Claude Code inbox socket are removed ([#2105](https://github.com/yw0nam/YUI/pull/2105)). | Nothing, unless your yui-notify configuration sets `wait.stop` or `wait.permission`: the keys are ignored; delete them. Answer Claude Code and Codex at their own terminals. Update yui-notify with the commands in its [README](https://github.com/yw0nam/YUI/blob/main/coding-agents/yui-notify/README.md). |
| Threads are read-only. A `PUT` to `/threads/<id>` ignores `ask`, and the answer routes `GET /threads/<id>/answer` and `GET /threads/answers` are removed ([#2106](https://github.com/yw0nam/YUI/pull/2106)). | A producer that waits for answers stops waiting. It posts Threads and reads replies from its own source ([Threads](../reference/threads.md)). |
| Chat Completions frames the client context in `<client_context>` tags, not in a bare `client_context:` system message ([#2159](https://github.com/yw0nam/YUI/pull/2159)). | Nothing, unless your Chat Completions backend parses the bare prefix. Match the tagged block instead. |
| `recent_cap` leaves `configs/screen.json`, and the client context drops the `recent switches` lines. Signal stamps read as local time with an age, such as `@12:31 local, 9min ago` ([#2168](https://github.com/yw0nam/YUI/pull/2168)). | Nothing, unless you set `recent_cap` or your backend reads the `recent switches` lines or the ISO signal stamp. |

### Fixes and smaller changes

#### Chat and turns

- A scheduled greeting that came due while the proactive gap held waits for the gap within its 120-minute window, instead of being dropped for the day ([#1980](https://github.com/yw0nam/YUI/pull/1980)).
- A greeting dropped on the same tick as an idle check-in comes due again once the gap opens ([#2010](https://github.com/yw0nam/YUI/pull/2010)).
- Sending from the unified chat window counts as your activity for idle check-ins ([#2159](https://github.com/yw0nam/YUI/pull/2159)).
- Each preset keeps its own delegation history ([#2159](https://github.com/yw0nam/YUI/pull/2159)).
- A signal payload string cannot carry `<client_context>` tags into the prompt ([#1925](https://github.com/yw0nam/YUI/pull/1925)).
- An admitted addressed turn carries an `exchange:` line with how far the characters' exchange has gone, and a reply without `address_character` ends it ([#2169](https://github.com/yw0nam/YUI/pull/2169)).
- Her own lines that cannot speak yet, because Rest, the proactive gap or a running turn holds them, wait in the waiting list and go out together as one turn. The bubble's trigger line says why she spoke ([#2168](https://github.com/yw0nam/YUI/pull/2168)).
- The client context gains `do not disturb:` and `waited:` lines for backend authors ([Client context](../reference/client-context.md)).
- Chat Completions and Responses turns run up to eight tool round trips, where v0.6.0 allowed three ([#2141](https://github.com/yw0nam/YUI/pull/2141)).

#### Windows and characters

- A seated character follows her host window when the user moves or resizes it ([#1916](https://github.com/yw0nam/YUI/pull/1916)).
- Her soles stand on the floor for any VRM during grounded motions ([#1952](https://github.com/yw0nam/YUI/pull/1952)).
- A sit or stand started while the pet window is hidden finishes at once ([#1950](https://github.com/yw0nam/YUI/pull/1950)).
- Going to and from the settings stage, she vanishes and lands when the stage is on another monitor or far away. An angry character may stay on the desktop and sulk ([#2116](https://github.com/yw0nam/YUI/pull/2116)).
- The Character menu shifts up to stay inside the window, and it opens, swaps lists and closes in one motion ([#2127](https://github.com/yw0nam/YUI/pull/2127)).
- The chip column groups urgent signals by source, one row per source, with the newest label and a `+N` button that unfolds the group in place. A chip leaves once the character speaks about its state ([#2131](https://github.com/yw0nam/YUI/pull/2131), [#2181](https://github.com/yw0nam/YUI/pull/2181)).
- The chip column always fits the window. It moves up for the speech bubble and the Ask card, then folds delegation, batched and Threads rows, and the oldest urgent groups, into one `+N` fold button ([#2181](https://github.com/yw0nam/YUI/pull/2181)).
- The chip details sheet fits again when the chip column moves ([#2140](https://github.com/yw0nam/YUI/pull/2140)). Dismiss on the last signal chip closes the sheet at once ([#1954](https://github.com/yw0nam/YUI/pull/1954)).
- The motion catalog gains 16 client-played motion ids that the backend cannot choose (`broker_publish: false`). When the purchased `thinking` clip is absent, she plays the free `thinking_free` stand-in ([#2115](https://github.com/yw0nam/YUI/pull/2115)).

#### Threads and terminals

- Thread reactions start on a tap of the Threads chip, when the waiting count reaches its threshold (3 by default), or when a Thread has waited its threshold (10 minutes by default). A Thread update alone does not start one ([#1957](https://github.com/yw0nam/YUI/pull/1957)).
- A Thread reaction plays motion: the Threads window jellies open, hops when raised, and she lands with a bounce ([#1948](https://github.com/yw0nam/YUI/pull/1948)).
- Thread turns is a device-wide setting, off by default, that can give the main character a turn for notable Thread updates or for every update ([#1921](https://github.com/yw0nam/YUI/pull/1921)).

#### Voice and settings

- The free Google Gemini key on the Connection page checks the key it holds, and a failed turn names its next step ([#2012](https://github.com/yw0nam/YUI/pull/2012)).
- An Active hours span whose start equals its end covers the whole day ([#1998](https://github.com/yw0nam/YUI/pull/1998)).
- The settings rail shows icons only when its labels would not fit, and a long character name ellipsizes in it ([#2060](https://github.com/yw0nam/YUI/pull/2060), [#2137](https://github.com/yw0nam/YUI/pull/2137), [#2139](https://github.com/yw0nam/YUI/pull/2139)).
- Segmented controls in settings select on Space, not Enter; arrows wrap, and Home and End do nothing ([#2071](https://github.com/yw0nam/YUI/pull/2071)).

#### App and plugins

- The macOS build declares 11.0 as its minimum system version, which the binary already required ([#1997](https://github.com/yw0nam/YUI/pull/1997)).
- A workflow's run button reads the response status, so an HTTP error answer shows a failure ([#2067](https://github.com/yw0nam/YUI/pull/2067)).
- The plugin release zip includes the plugin's `skills` folder ([#2082](https://github.com/yw0nam/YUI/pull/2082)).
- A YUI-hosted MCP server sends signal groups through an MCP notification ([#2085](https://github.com/yw0nam/YUI/pull/2085)).

### Known issues

- Fish Audio announced `s2.1-pro-free`, which **Turn on voice** on the Voice page sets, as free through November 30, 2026. If its free access has ended, speech fails and the bubble says the voice cannot speak ([#1813](https://github.com/yw0nam/YUI/issues/1813)).
- OpenAI shuts down `tts-1`, `tts-1-hd` and `gpt-4o-mini-tts` on January 6, 2027. The OpenAI TTS provider preset sets `gpt-4o-mini-tts` ([#2171](https://github.com/yw0nam/YUI/issues/2171)).

## v0.6.0

### Highlights

- The settings window has a **Plugins** page, where you install an official or community plugin from the Catalog and turn it on ([Plugins](plugins.md)).
- A plugin's tools and skills reach the backend through three bridge tools, `yui_tool_describe`, `yui_tool_call` and `plugin_skill`, and the Terminal and Threads tools load on demand ([Client Tools](../reference/client-tools.md)).
- The `browser` tool comes from the official `browser` plugin, which you install from the Catalog ([Plugins](plugins.md)).
- The **Terminal** tab in Threads opens host terminals you share with the backend. The backend needs your **Allow** first ([Terminal tools](../reference/client-tools.md#terminal-tools)).
- **Default** reasoning effort sends no effort, so the model applies its own default ([Connect a backend](connect-a-backend.md)).
- The **Waiting for you** chip opens the Threads window. **Mark read** takes a Thread off the Waiting tab; its open ask stays answerable from All ([Threads](../reference/threads.md)).
- yui-notify posts Threads for coding agents. On macOS, a Codex permission request posts without an ask while Codex's host app is in front. It also ships the `/yui-notify:thread-producer` skill ([yui-notify](https://github.com/yw0nam/YUI/blob/main/coding-agents/yui-notify/README.md)).
- A backend's approval or clarify question reaches you as an **Ask** card, which can take several choices ([Threads](../reference/threads.md)).
- Type `/` in the text input to run the backend's commands, such as `/status`, over push ([Push transport](../reference/push-transport.md)).
- **Quick start** on the **Connection** page takes a free Gemini key to a first conversation. Voice is optional, and **Maybe later** skips it ([Connect a backend](connect-a-backend.md)).
- The bundled character is VRoid's AvatarSample_A. The **Body** page links to VRoid Hub for free models ([Installation](installation.md)).

### Breaking changes

| Change | What you do |
| --- | --- |
| yui-notify removes `agent.*` signals, `events.*` configuration, and `test --delivery`. | Hooks post Threads without character turns, and Codex answers through synchronous hooks. Configure `endpoint`, `wait.stop`, and `wait.permission`, and use `test` to send a completed Thread ([yui-notify](https://github.com/yw0nam/YUI/blob/main/coding-agents/yui-notify/README.md)). |
| The `briefing.py migrate` command, the daily briefing's one-time folder move, is removed ([#1652](https://github.com/yw0nam/YUI/pull/1652)). | Nothing, unless your spool holds day folders at its root: move them into `reports/` by hand. |
| The Expression Broker connection is removed, and client-declared tools carry expression cues ([#1654](https://github.com/yw0nam/YUI/pull/1654)). | Nothing, unless you set `broker_base_url`: the key is ignored. A backend that does not pass a request's tools to its model carries expression cues only on Push, so set **Type** in the Chat section of the **Connection** page to **Push** ([Push transport](../reference/push-transport.md)). |
| `POST /agent-event` is removed ([#1655](https://github.com/yw0nam/YUI/pull/1655)). | Nothing, unless a hook posts to `/agent-event`: post a signals envelope to [`/signals`](../reference/signals-ingress.md) instead. |
| The `immediate` delivery class and a `/signals` request without an envelope are removed ([#1656](https://github.com/yw0nam/YUI/pull/1656)). | Nothing, unless a producer sends `immediate` or no envelope: send `urgent` or `batched` inside an envelope. |
| The factorio server moves to `plugins/factorio`, and the avatar, desktop-control, shell-sandbox, browser-cdp and router servers under `Mods/` are removed ([#1674](https://github.com/yw0nam/YUI/pull/1674)). | Nothing, unless you run one of the removed servers or factorio from a checkout: the servers' folders are gone, and factorio runs from `plugins/factorio`. |
| `address_character.to` and `rate_relation.toward` drop their enum of open presets, and each turn lists the open characters instead ([#1686](https://github.com/yw0nam/YUI/pull/1686)). | Nothing, unless your backend picks those arguments from the enum: it reads the `open characters:` line in the client context ([Client Context](../reference/client-context.md)). |
| Reasoning effort starts at **Default**, which sends no effort, and an unknown stored value reads as **Default** ([#1700](https://github.com/yw0nam/YUI/pull/1700)). | A preset that stored **None** keeps it. Pick **Default** once to let the model apply its own. |
| The built-in `browser` tool, the **Allow browser use** switch, and the `yui.browser` setting are removed; the tool comes from the official `browser` plugin ([#1704](https://github.com/yw0nam/YUI/pull/1704)). | Install the `browser` plugin on the **Plugins** page and turn it on ([Plugins](plugins.md)). |
| The bed scene, `go_to_bed`, the lying posture, and the wake line are removed ([#1757](https://github.com/yw0nam/YUI/pull/1757)). | Remove `go_to_bed` from your backend's `body_action` choices. `POST /avatar/command` rejects it as an unknown action. |
| A Chat Completions response with a cue and no text gets an answer, whatever its `finish_reason` ([#1796](https://github.com/yw0nam/YUI/pull/1796)). | A backend that ends a cue-only turn with `finish_reason: "stop"` as silence gets a follow-up request. Answer with an empty follow-up to stay silent. |
| AvatarSample_A replaces Sendagaya Shino as the bundled default VRM ([#1850](https://github.com/yw0nam/YUI/pull/1850)). | Nothing, unless you used Sendagaya Shino: a stored selection of it loads the default. Add your own copy with **Add from file…** in the **Body** page's VRM section. |
| Push Stop covers the newest 200 turn ids, not every outstanding turn ([#1880](https://github.com/yw0nam/YUI/pull/1880)). | Nothing, unless a backend leaves more than 200 turns unfinished and needs Stop to reach the older ones. |
| The loopback ingress serves one request per connection, with read deadlines and at most 64 open connections ([#1884](https://github.com/yw0nam/YUI/pull/1884)). | A producer that reuses one keep-alive connection for many posts must open a new connection for each request. Headers must arrive within 5 seconds, and the body within 10 seconds ([`/signals`](../reference/signals-ingress.md)). |

### Fixes and smaller changes

#### Chat and turns

- `address_character` hands a message to another character only when the user asks for the handoff ([#1695](https://github.com/yw0nam/YUI/pull/1695)).
- Enum-mode `emotion_text` takes a sequence of table tags ([#1727](https://github.com/yw0nam/YUI/pull/1727)).
- Speech bubbles drop HTML that Markdown does not produce, such as forms ([#1789](https://github.com/yw0nam/YUI/pull/1789)).
- A turn that hits a rate limit (HTTP 429) shows one plain line ([#1801](https://github.com/yw0nam/YUI/pull/1801)).

#### Windows and characters

- Signal chips stay inside the strip beside the character at every window size ([#1679](https://github.com/yw0nam/YUI/pull/1679)).
- The signal details sheet stays inside the pet window, and opening it never scrolls the page ([#1697](https://github.com/yw0nam/YUI/pull/1697)).
- The character's soles stand on the floor line at their near edge ([#1761](https://github.com/yw0nam/YUI/pull/1761)).
- The Threads and delegation chips fold in a narrow pet window ([#1767](https://github.com/yw0nam/YUI/pull/1767), [#1773](https://github.com/yw0nam/YUI/pull/1773)).
- On macOS 26.2, the Threads window's resize edges show a resize cursor ([#1782](https://github.com/yw0nam/YUI/pull/1782)), and the settings hint dot shows the pointer cursor ([#1788](https://github.com/yw0nam/YUI/pull/1788)).
- VRoid VRM 0.x models show surprised, curious, and embarrassed expressions ([#1848](https://github.com/yw0nam/YUI/pull/1848)).

#### Threads and terminals

- The Threads store targets 200 Threads, but keeps Threads that wait for an answer, so it can hold more ([#1885](https://github.com/yw0nam/YUI/pull/1885)).
- In the Threads, Terminal, delegation, and workflow lists, a click, the focused row, and the scroll position survive a snapshot ([#1894](https://github.com/yw0nam/YUI/pull/1894)).
- The Ask card's buttons and text field show a visible focus ring, and a folded delegation chip keeps its accessible name ([#1829](https://github.com/yw0nam/YUI/pull/1829), [#1831](https://github.com/yw0nam/YUI/pull/1831), [#1839](https://github.com/yw0nam/YUI/pull/1839)).
- At most 16 terminals can be open at once ([#1881](https://github.com/yw0nam/YUI/pull/1881)).
- The Terminal tab sends whole Hangul syllables typed through WebKit's Korean IME ([#1783](https://github.com/yw0nam/YUI/pull/1783)).
- Copying inside tmux in a Terminal reaches the system clipboard ([#1793](https://github.com/yw0nam/YUI/pull/1793)).

#### Voice and settings

- TTS recovers when the voice server starts after the app ([#1847](https://github.com/yw0nam/YUI/pull/1847)).
- The Connection page shows whether the STT and TTS servers answer. **Reconnect** appears when a server cannot be reached or does not answer in time ([#1871](https://github.com/yw0nam/YUI/pull/1871)).
- A text size setting, five steps from 90% to 140%, scales the text in every window ([#1775](https://github.com/yw0nam/YUI/pull/1775)).

#### App and plugins

- The daily briefing page reads as a ruled reference sheet, with one lead item per section ([#1649](https://github.com/yw0nam/YUI/pull/1649)).
- The macOS build carries an ad hoc signature, so the first launch offers **Open Anyway** in System Settings instead of refusing the app as damaged ([#1696](https://github.com/yw0nam/YUI/pull/1696)).
- A running plugin states its tool count once on the **Plugins** page ([#1707](https://github.com/yw0nam/YUI/pull/1707)).
- The `browser` plugin 0.1.1 starts ego lite outside its job on Windows, and a stalled screenshot is bounded ([#1754](https://github.com/yw0nam/YUI/pull/1754)).
- Plugin servers stop cleanly: Windows waits for the process, and macOS and Linux clean up what a killed app left ([#1755](https://github.com/yw0nam/YUI/pull/1755), [#1756](https://github.com/yw0nam/YUI/pull/1756)).

### Known issues

- If Fish Audio ends free access to `s2.1-pro-free`, the voice model that Quick start sets by default, speech fails and the bubble only says the voice cannot speak ([#1813](https://github.com/yw0nam/YUI/issues/1813)).
