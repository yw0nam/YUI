---
description: "The contract for the tools YUI runs when the backend calls them: arguments, results and transports."
---

# Client tools

A client tool is a tool YUI runs itself when the backend calls it, and this page is the contract for its built-in tools: arguments, results, the transports that carry each call, and the code that declares and runs it. A backend author reads it to make a call; a client author reads it to add a tool.

Facts the backend needs to judge a turn arrive in `client_context` ([client-context.md](client-context.md)). Declared tools are the actions a reply performs: `generate_express`, `body_action`, `address_character`, `rate_relation`, `set_mood`, `show_artifact`, `yui_look_screen`, `yui_run`, `yui_read_file`, `yui_write_file`, `yui_edit_file`, `yui_search_files` and `yui_exec`. `yui_run` reaches everything else through the `yui` API: YUI's settings, state, info, Threads, letters, terminals, plugins, guides and, while noticing is on, the activity record.

```mermaid
flowchart TB
  A["Catalog: the built-in tools"] --> B["How each transport declares them"]
  A --> C["The schema the model reads"]
  A --> D["Tool-call round trip"]
  D --> E["Results, images and unanswered calls"]
  A --> F["Per-tool contracts: rate_relation, set_mood, address_character, body_action, yui_look_screen, yui_read_file, yui_write_file, yui_edit_file, yui_search_files, yui_exec, yui_run"]
  A --> G["Backend capability and adding a tool"]
```

Each row gives one tool's purpose, its arguments and result, the transports that carry it, the panel its calls raise, and the code that builds and runs it.

| Name | Purpose | Arguments and result | Transports | Panel | Schema built in | Call executed in |
|---|---|---|---|---|---|---|
| `generate_express` | Places an Express cue (face, body motion, voice direction) on the speech around the call | Arguments `emotion_id`, `strength`, `motion_id`, `voice`, each optional ([cue contract](client-context.md#tool-arguments)). Result: `ok`, or `partial: motion_id dropped, the body holds its <sitting\|peeking> pose` when a `motion_id` arrives under a held pose | Chat Completions as a declared tool. WebSocket as cues inside `render` and `speech` segments | `none` | `createGenerateExpressTool` in `src/io/chat/tools/express.ts` | `runClientCall` in `src/io/chat/stream/client-tool-run.ts` |
| `body_action` | Moves the body: sit on a window's top edge, peek around its edge, move to a named spot, or stand up | Arguments `action` plus the field it needs: `app` for `sit_on_window`, `side` for `peek`, `spot` and an optional `monitor` for `move_to`; `stand` needs none. Result: `ok`, or one of the words `not_found`, `blocked`, `interrupted`, `busy`, `unsupported`, `timeout` after its 15 s wait, or `error: missing field <app\|side\|spot>` and `error: invalid field <app\|side\|spot>` for an absent or invalid argument. `monitor` takes a display's index or a part of its name, and `not_found` lists the windows or displays there are ([details](#body_action)) | Chat Completions and WebSocket (`tool_call`/`tool_result`) | `none` | `createAvatarTools` in `src/io/chat/tools/avatar.ts` | `runClientCall` in `src/io/chat/stream/client-tool-run.ts`; on WebSocket the consumer in `src/io/chat/websocket/tool-calls.ts` |
| `rate_relation` | Moves this character's relation toward the user or another open character by one small step, with the reason | Arguments `toward`, `delta` and `why`. Result: the attitude word after the change, `clamped: <attitude>` when the cap or the range held the value, or a refusal such as `error: unknown target` ([details](#rate-relation)) | Chat Completions and WebSocket (`tool_call`/`tool_result`) | `none` | `createRateRelationTool` in `src/io/chat/tools/relation.ts` | `runClientCall` in `src/io/chat/stream/client-tool-run.ts`; on WebSocket the consumer in `src/io/chat/websocket/tool-calls.ts` |
| `set_mood` | Sets this character's lasting Mood, with a reason, or clears it | Arguments `emotion_id` (one of `sad`, `happy`, `relaxed`, `sleepy`, `angry`, `embarrassed`, or `null` to clear), `intensity` (`low`, `medium` or `high`) and `reason`. Result: `<emotion> (<band>)` such as `happy (medium)`, `neutral` for a clear, or a refusal such as `error: mood is off` ([details](#set_mood)) | Chat Completions and WebSocket (`tool_call`/`tool_result`) | `none` | `createSetMoodTool` in `src/io/chat/tools/mood.ts` | `runClientCall` in `src/io/chat/stream/client-tool-run.ts`; on WebSocket the consumer in `src/io/chat/websocket/tool-calls.ts` |
| `show_artifact` | Shows or updates one read-only Markdown, code, text or HTML sheet in a zero-privilege companion window beside the character | Arguments `title`, `kind` (`markdown`, `code`, `text`, `html`), `content` (max 16 KiB UTF-8), optional `language` (`code` only), `artifact_id` (alone it opens an offered sheet) and `open` (default true). Result: `ok: shown <id>`, `ok: updated <id>`, `ok: offered <id>`, or `error: ...` ([details](#show_artifact)) | Chat Completions and WebSocket; every Tauri pet window | `none` | `createShowArtifactTool` in `src/features/artifacts/io/show-artifact-tool.ts` | `runClientCall` in `src/io/chat/stream/client-tool-run.ts`; on WebSocket the consumer in `src/io/chat/websocket/tool-calls.ts` |
| `address_character` | Names the character this reply is for, so that character receives a turn after the reply's playback; a reply without this call ends the characters' exchange | Arguments `to` (string: a name from the `open characters:` line) and optional boolean `handoff`, which passes the user's message to that character to answer. Result: `ok`, `ignored: already addressed <name>`, `error: unknown target` | Chat Completions and WebSocket (`tool_call`/`tool_result`) | `none` | `createAddressCharacterTool` in `src/io/chat/tools/address-character.ts` | `runClientCall` in `src/io/chat/stream/client-tool-run.ts`; on WebSocket the consumer in `src/io/chat/websocket/tool-calls.ts` |
| `yui_look_screen` | Screenshots the focused window or a display for the model: the display she is on, or one named by index or name | Optional arguments `source` (`"front_window"` or `"monitor"`, default `"monitor"`), `monitor` (a display's index or a part of its name) and `why`. Result: `{ "text": "screenshot of display <n>", "images": [<data URL>] }` or the `front_window` text, a `denied` answer, or an `error:` string ([details](#yui_look_screen)) | Chat Completions and WebSocket; every Tauri pet window | `none` | `createLookScreenTool` in `src/io/chat/tools/look-screen.ts` | `runClientCall` in `src/io/chat/stream/client-tool-run.ts`; on WebSocket the consumer in `src/io/chat/websocket/tool-calls.ts` |
| `yui_run` | Runs a backend script against the `yui` API: YUI's settings, state and info, and the namespaces the window has ([The yui API](#the-yui-api)) | Argument `code` (string: an async function body). Result: a JSON object with `status`, `result` or `error`, `logs`, and the optional `note`, `writes` and `images` ([details](#yui_run)); `error: timed out after 121 s` when the wait passes | Chat Completions and WebSocket (`tool_call`/`tool_result`) | `terminal` (absent) | `createYuiRunTool` in `src/io/chat/tools/run/yui-run-tool.ts` | `runClientCall` in `src/io/chat/stream/client-tool-run.ts`; on WebSocket the consumer in `src/io/chat/websocket/tool-calls.ts` |
| `yui_read_file` | Reads a UTF-8 text file, lists a directory, or returns a PNG/JPEG image | Arguments `path` (absolute), optional `offset` and `limit`, and optional `why`. Result: numbered lines, directory rows, or text with an image data URL; refusals and the Ask card are in [Folder access](#folder-access-commands-and-the-ask-card) | Chat Completions and WebSocket; every Tauri pet window | `files` | `src/features/local-access/io/local-tools.ts` | `local_read_file` in `src-tauri/src/local_access` |
| `yui_write_file` | Creates or overwrites a UTF-8 text file | Arguments `path` (absolute) and `content`, and optional `why`. Result: `wrote <n> bytes to <path>`; refusals and the `Read & edit` Ask are in [yui_write_file](#yui_write_file) | Chat Completions and WebSocket; every Tauri pet window | `files` | `src/features/local-access/io/local-tools.ts` | `local_write_file` in `src-tauri/src/local_access` |
| `yui_edit_file` | Replaces one exact, unique substring in a UTF-8 text file | Arguments `path` (absolute), `old_string` and `new_string`, and optional `why`. Result: `edited <path>`; refusals and the `Read & edit` Ask are in [yui_edit_file](#yui_edit_file) | Chat Completions and WebSocket; every Tauri pet window | `files` | `src/features/local-access/io/local-tools.ts` | `local_edit_file` in `src-tauri/src/local_access` |
| `yui_search_files` | Searches file names and UTF-8 lines under a local folder | Arguments `path` (absolute directory), `query`, optional `regex` and `why`. Result: `F` and `L` rows, or `No matches.`; refusals and the Ask card are in [Folder access](#folder-access-commands-and-the-ask-card) | Chat Completions and WebSocket; every Tauri pet window | `files` | `src/features/local-access/io/local-tools.ts` | `local_search_files` in `src-tauri/src/local_access` |
| `yui_exec` | Runs one non-interactive shell command in a local folder | Arguments `command`, `cwd` (absolute folder), optional `timeout_ms` and `why`. Result: a JSON object with `exit_code`, `timed_out`, `stdout`, `stderr` and `truncated`; the four-answer Ask, Command allowance, All commands and waits are in [yui_exec](#yui_exec) | Chat Completions and WebSocket; every Tauri pet window | `terminal` | `src/features/local-access/io/local-tools.ts` | `local_exec` in `src-tauri/src/local_access` |

The Panel column names the tool panel a call raises: `none` for her own acts, which show no panel. A tool with no panel set shows the terminal panel. A backend's `tool_status` for a tool the client declared takes its panel from this column.

## Declaration per transport

| Transport | Who declares the tool | How a call reaches the client |
|---|---|---|
| Chat Completions | The client declares the window subset in `tools[]` of every request | `delta.tool_calls` fragments |
| WebSocket | The client, in `hello.tools` of the connection and in a `tools` frame whenever the declared tools change | `tool_call` frames ([websocket-transport.md](websocket-transport.md)). `generate_express` is not declared there: its cues arrive in `render` and `speech` segments |

::: tip
`generate_express` is the one tool a WebSocket connection never declares. Its cues reach the client inside `render` and `speech` segments instead of a `tool_call` frame.
:::

### Which window declares which tools

`createClientTools` in `src/io/chat/tools/client-tools.ts` lists `generate_express` first, then the tools a window hands it. `src/app/turn/pet-window-tools.ts` builds that list per window.

| Window | Tools it hands to `createClientTools` |
|---|---|
| Every pet window | `rate_relation`, `set_mood` and `address_character`, and under Tauri `show_artifact`, `yui_look_screen`, `yui_run`, `yui_read_file`, `yui_write_file`, `yui_edit_file`, `yui_search_files` and `yui_exec` |
| `main` | the tools of every pet window, plus `body_action` |
| A bound pet window | `rate_relation`, `set_mood`, `address_character`, and under Tauri `show_artifact`, `yui_look_screen`, `yui_run`, `yui_read_file`, `yui_write_file`, `yui_edit_file`, `yui_search_files` and `yui_exec` |
| The browser build | `rate_relation`, `set_mood` and `address_character` |

`main` alone creates the avatar executor and the Threads client, so only that window runs `body_action` and has the `yui.look` and `yui.threads` namespaces.

Under Tauri every pet window has `yui.guide`, `yui.terminal`, `yui.plugins` and `yui.waiting`: the terminals are the Rust shell's, which holds every Terminal, and the plugins are the MCP host's. `yui.waiting` reads that window's own waiting list, buffered signal groups and ended candidates.

`src/app/turn/wire-dispatcher.ts` builds the registry from that list for each turn, as the `clientTools` dependency of the backend caller. The registry reads the vocabulary loaded at that moment, so a vocabulary edit (an added emotion, an added motion, a different voice engine, a different motion selection) reaches the schema on the next turn.

### Switch states

Every switchable in-app tool is declared in every switch state: the declared set (`tools[]` on Chat Completions, `hello.tools` on WebSocket) is identical whether the switch is on or off, so provider prompt caches keep matching the request prefix.

The switch is read when a call executes, so one turned off after the request went out still refuses the call. `rate_relation` answers `error: relations are off` while the Relations switch is off. `set_mood` answers `error: mood is off` while the Mood switch is off. `yui_look_screen` has no switch: it answers `error: screen capture is off` while `privacy.screen_requests` is off.

Each turn's client context carries one `tool switches:` line stating the on/off state of every switchable tool the window declares ([client-context.md](client-context.md)).

::: warning
A switch never changes the declared set. The client reads it when the call runs, so a switch turned off after the request went out still refuses that call.
:::

## Declared schema

`generate_express` is declared as an OpenAI function schema generated from the loaded vocabulary. Expression therefore works against any OpenAI-compatible endpoint whose model supports tool calling.

| Parameter | Schema |
|---|---|
| `emotion_id` | `string`, `enum` = the registry ids the loaded VRM can resolve; `neutral` always, and every registry id before a VRM loads |
| `strength` | `string`, `enum` `low`, `medium`, `high`, declared beside `emotion_id` |
| `motion_id` | `string`, `enum` = the loaded motion registry's ids minus reactive, ambient and `broker_publish: false` motions, narrowed by the user's expression-motion selection |
| `voice` | `object`. Its `properties`, `required` and bounds are the active TTS provider's voice schema ([cue contract](client-context.md#voice-schema)). The property is absent when the provider or model declares no voice schema |

Every parameter is optional and `additionalProperties` is `false`.

While the body holds a `sitting` or `peeking` pose, the schema stays byte-identical. A call that carries `motion_id` drops it and answers `partial: motion_id dropped, the body holds its <sitting|peeking> pose`.

A `voice` is a voice direction: per-sentence direction for the TTS voice, in the active provider's own terms. The provider's voice schema declares its properties, their bounds and their allowed values, plus a `description` for each. The tool's `voice` property carries a description that says it directs the speech around the call and never holds the words to speak.

### Shape on each transport

Chat Completions nests the schema: `{"type":"function","function":{"name","description","parameters"}}`. A request with an empty registry carries no `tools` key.

### Cost per request

Each request of a turn carries the whole declared set again, round trips included. The main window declares these tool schemas: `generate_express`, `rate_relation`, `set_mood`, `address_character`, `body_action`, `yui_look_screen`, `show_artifact`, `yui_read_file`, `yui_write_file`, `yui_edit_file`, `yui_search_files`, `yui_exec` and `yui_run`.

The schema bytes change only when the vocabulary does: the emotion registry, the loaded VRM, the motion catalog or the user's motion selection, or the TTS provider or its model. Between those changes every request repeats the same prefix, which a provider's prompt cache can match.

### Motion selection

When the motion selection is empty, the schema omits `motion_id` and the tool description omits body motion. A cue that names a deselected motion still renders: the selection limits what the model is offered.

## Tool-call round trip

```mermaid
sequenceDiagram
  participant Y as YUI client
  participant B as Backend
  Y->>B: request with tools[]
  B-->>Y: speech, then a call
  Note over Y: Chat Completions holds the fragments until a finish_reason or the stream end
  Y->>Y: run the call, in index order
  Note over Y: a generate_express cue plays here, before any round trip is sent
  Note over Y,B: only for a tool that answers a question, or cues with no text
  Y->>B: request with the speech, the call and its result
  B-->>Y: the spoken reply
```

On WebSocket the call arrives on the open connection instead:

```mermaid
sequenceDiagram
  participant Y as YUI client
  participant B as Backend
  Y->>B: hello with hello.tools
  B-->>Y: tool_call
  Y->>Y: run the call
  Y-->>B: tool_result
  Note over Y,B: generate_express is not declared here
```

`generate_express` has no frame here: its cues arrive inside `render` and `speech` segments.

### When a call is executed

On Chat Completions a call arrives as `chat.completion.chunk` tool-call deltas (`delta.tool_calls[].function.arguments`). The client accumulates the fragments per call index and holds them until a chunk carries a `finish_reason`, or until the stream ends.

It then executes the held calls in index order, and `generate_express` plays its cue at that point. A server that sends `finish_reason` once, on the last chunk of the response, delivers every cue of that response after that response's text.

The cue plays before any round trip is sent.

On Chat Completions the model sees a `partial:` result only on a multi-tool or follow-up round trip: the client sends it when another tool needs an answer or the model waited for the call (`shouldAnswer` in `src/io/chat/stream/client-tool-run.ts`).

### When results go back

The results go back to the model in two cases:

1. A tool that answers a question ran, and its result is the reason the model called it.
2. Only cue-only tools ran and the response had no text, so the model is waiting for them. On Chat Completions `finish_reason` plays no part, because servers report different values on a response that called tools.

`generate_express` is cue-only. A response that spoke alongside its cues is a complete turn, and answering it makes the model say the reply again.

A model stays silent by answering that round trip with no text, and the turn ends with no speech (firing ≠ judgment).

The cycle repeats while the model keeps asking, up to eight round trips per turn (`MAX_TOOL_ROUND_TRIPS` in `src/io/chat/stream/stream-helpers.ts`). Past eight the client closes the turn with the text it has.

Speech from consecutive responses of a turn is joined with one space, unless the earlier text ends in whitespace or one of `。` `！` `？` or the later text starts with whitespace.

A tool whose execution throws returns `error: <message>` as its result. A call whose arguments are unparseable JSON is not run and returns `error: arguments JSON parse failed: <message>` as its result and plays no cue. The result goes back to the model under the same rule as any other result.

### What goes back on a call

On Chat Completions an executed call goes back on the assistant message with its top-level fields beyond `index`, `id`, `type` and `function`, so a server's per-call state reaches the next request.

### On the wire

Chat Completions appends two things to the message array of the turn in flight: the assistant message carrying the response's spoken text as `content` beside the `tool_calls` (`content: null` when the response said nothing), and one `role: "tool"` message per call (`tool_call_id` and the result string). It then sends the whole array again with the same `tools[]`.

On Chat Completions, every request of the turn carries the same `user` value.

```jsonc
// request 1: messages + tools[]
// response 1: speech deltas, then tool-call deltas
{"choices":[{"index":0,"delta":{"content":"Let me check."},"finish_reason":null}]}
{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"lookup","arguments":"{\"q\":\"answer\"}"}}]},"finish_reason":null}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}

// request 2: the same messages and tools[], with these two appended
{"role":"assistant","content":"Let me check.","tool_calls":[{"id":"call_1","type":"function","function":{"name":"lookup","arguments":"{\"q\":\"answer\"}"}}]}
{"role":"tool","tool_call_id":"call_1","content":"42"}

// response 2: the spoken text
{"choices":[{"index":0,"delta":{"content":"It is 42."},"finish_reason":null}]}
{"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}
```

### Image results

An image result carries its `text` in the Chat Completions tool message, with the note that the image follows in the next user message. One image-only user message with `image_url` parts follows all tool messages of that round.

WebSocket carries the text in `tool_result.result` and the data URLs in `tool_result.images`.

Under `yui_run`, an image reaches the model only when the script's returned value holds its handle ([Image handles](#image-handles)).

### Tools the backend runs

A tool outside the registry runs on the backend, and the client shows it as tool status and sends no result.

Chat Completions shows `done` alone, when the held call is released.

Only a tool whose name is exactly `generate_express` plays an expression cue, and only a registered tool receives an answer.

### What the next turn carries

Tool traffic lives in the in-flight request, and the next Chat Completions turn is rebuilt from the stored transcript, which holds user and assistant speech text.

## rate_relation

The client keeps one directed integer per target and preset; a target is `user` or another preset. The value runs from -20 to 20, starts at 0, and falls in five attitudes: hostile ≤ -12, cold ≤ -4, neutral, warm ≥ 4, close ≥ 12. The store is `yui.relations`, or `yui.<id>.relations` on a preset other than the default (see [signals-ingress.md](signals-ingress.md#relations)).

The backend moves the value. The client holds it, caps it, renders it as the `relation:` line of every turn ([client-context.md](client-context.md#relation)) and shows the attitude in the preset row of the settings window. The client never changes the value on its own: no decay, no rule of its own.

### Arguments and result

| Argument | Shape |
|---|---|
| `toward` | A string: `user`, or a name from the `open characters:` line |
| `delta` | An enum: -2, -1, 1 or 2 |
| `why` | A string of at most 80 characters |

The result is the attitude word after the change: `hostile`, `cold`, `neutral`, `warm` or `close`.

A call cut by the daily cap or the range answers `clamped: <attitude>`. A second call for the same target in the same turn answers `ignored: already rated <toward> this turn`.

A refusal is one of these strings:

- `error: unknown target`
- `error: invalid field delta`, for a `delta` outside the enum
- `error: invalid field why`, for a non-string `why`
- `error: reserved reason`, for the `why` `set by the user`
- `error: relations are off`, while the Relations switch is off

### Targets and the cap

`toward` names `user` or one of the other presets open at that moment (main's active preset and the open pet windows), as the `open characters:` line of the turn lists them ([client-context.md](client-context.md#open-characters)).

The schema carries no enum, so the declared set is identical whatever is open and provider prompt caches keep matching. The name is checked when the call runs against the presets open at that moment.

A preset named `user` is listed as `user (character)`, so the bare `user` is always the human. The entry maps to the preset id; an entry outside the list answers `error: unknown target`.

`delta` is one of -2, -1, 1, 2, and `why` is the reason in at most 80 characters; it is stored with the change and shown to the user, so it is written for the user to read.

One accepted call per target per turn: a second call for the same target in the same turn answers `ignored: already rated <toward> this turn` and changes nothing.

At most 4 points of change per target per local calendar day, counted as the sum of the absolute deltas accepted that day. A call that would pass the cap, or push the value past -20 or 20, is cut to what fits and answers `clamped: <attitude>`; a call cut to nothing is not logged.

The result is the attitude after the change, so the model knows where it stands without a number.

### The Relations switch

The Build relations switch (settings → Character → Build relations, on by default, one switch for every preset) turns relations off as a whole. While it is off, `rate_relation` stays declared, carries the switch id `relations`, and answers `error: relations are off`; the turn carries no `relation:` line, and the stored values are kept.

In the **How she feels** row on **Character**, the user sets a value by hand with a slider: the change is logged as one jump with the reason `set by the user`, spends none of the daily cap, and is held only by the range.

That reason is reserved for the user: a call whose `why` is `set by the user` answers `error: reserved reason` and changes nothing.

## set_mood

The backend sets this character's lasting Mood: one of six lasting emotions at one of three strengths, with the reason the user reads. The client decays it from the write, and a read reports the strength it has fallen to. The store is `yui.mood`, or `yui.<id>.mood` on a preset other than the default.

### Arguments and result

| Argument | Shape |
|---|---|
| `emotion_id` | One of `sad`, `happy`, `relaxed`, `sleepy`, `angry` or `embarrassed`, or `null` to clear |
| `intensity` | `low`, `medium` or `high` |
| `reason` | A string; it is made one line, and a longer text is cut to 80 characters |

`emotion_id` is required. A set also takes `intensity` and `reason`; a clear takes `emotion_id: null` and nothing else.

The result is `<emotion> (<band>)` after a set, such as `happy (medium)`, where `<band>` is `low`, `medium` or `high`; a clear answers `neutral`.

One committed call per turn: a second call with the same arguments answers the first result again, and one with other arguments answers `ignored: mood already set this turn` and changes nothing. A call that fails validation spends no allowance, so a valid call may follow it in the same turn.

A call on a turn the user stopped answers `error: turn stopped` and commits nothing.

A refusal is one of these strings:

- `error: mood is off`, while the Mood switch is off
- `error: emotion_id null takes no other field`, for a clear with any other argument
- `error: <id> is a beat, not a lasting mood`, for `surprised`, `thinking` or `curious`
- `error: use emotion_id null to clear`, for `neutral`
- `error: invalid field emotion_id`, for any other value or an absent one
- `error: invalid field intensity`, for an `intensity` outside the three
- `error: invalid field reason`, for a missing, non-string or blank `reason`
- `error: unknown field <key>`, for an argument the tool does not declare

### The Mood switch

The Show mood switch (settings → Character → Show mood, on by default, one switch for every preset) turns Moods off as a whole. While it is off, `set_mood` stays declared, carries the switch id `mood`, and answers `error: mood is off`; the stored record is kept and keeps decaying.

## address_character

The backend names, per reply, which other open character the reply speaks to. `to` names one of the other presets open at that moment (main's active preset and the open pet windows), as the `open characters:` line of the turn lists them ([client-context.md](client-context.md#open-characters)).

The schema carries no enum, so the declared set is identical whatever is open and provider prompt caches keep matching. The name is checked when the call runs against the presets open at that moment. The entry maps to the preset id; an entry outside the list answers `error: unknown target`. The user is never a target.

A reply that names no character ends the exchange between the characters. The tool's description tells the backend to name one only when it has something new to tell them.

### Handoff

Optional boolean `handoff` passes the user's message on this turn to the named character, who takes it and answers the user. The tool's description tells the model to set it only when the user asks to pass their message to that character, and to say only briefly in its own reply that it passed it on.

The receiving trigger carries `user_message` verbatim from the admitted user turn. A turn without a user message produces a plain address even when `handoff` is true.

### After the reply

One call per reply: a second call in the same turn changes nothing and answers `ignored: already addressed <name>`, where the name is the character addressed first.

The call records the recipient on the turn, and when the turn ends `ok` having spoken and the reply's playback has finished, the client emits the `yui://character-addressed` bridge event. The named character's window turns that event into an `addressed` turn ([client-context.md](client-context.md#addressed)) held by the chain cap `rate_limit.addressed_chain_max`.

The client routes; the named character's backend decides whether to answer, and a `[SILENT]` reply ends the exchange.

### No switch

The tool has no switch, so `tool switches:` does not list it, and it stays declared whatever the Relations switch holds.

## yui_run

`yui_run` runs a script the backend writes against the `yui` API: the namespaces its window has, listed under [The yui API](#the-yui-api). `code` is the body of an async function, so the script uses `await` and returns a JSON value.

The description's first sentence names what the window can do, from its namespaces. In `main` it reads `YUI: body, Threads, letters, terminals, add plugins, guides, settings.`, and adds `activity` after `letters` while noticing is on. It stays within 80 characters, because a backend may show only a tool's first sentence; Hermes's tool search cuts it there.

The rest of the description tells the backend to call `help()` first, which returns the API as text, and names the settings a user asks for most.

### Model requirements

`yui_run` works only as well as the model writes scripts. The client does not repair a script that loses its own result.

In 40 test turns (120 calls) through Hermes Agent, Claude Sonnet 5.5 always called `help()` first, returned at the top level and returned image handles whole. The test used stub namespaces, so it shows that a returned handle reaches the model, not how well the model reads a real screen.

Models weaker at tool calling and code lose their results more often. On the same user messages, GPT-OSS-120B sometimes wrapped its code in an async function with no top-level `return`, repeated that shape after it failed, or skipped the tool. Gemma-4-26B-A4B returned a screenshot's `text` instead of its handle and called methods the API does not declare.

### Sandbox

The script reaches these host globals: `yui`, `help()`, `console.log`, `setTimeout` and `clearTimeout`. The QuickJS built-ins such as `JSON`, `Math` and `Promise` remain ([`sandbox.ts`](https://github.com/yw0nam/YUI/blob/main/src/io/chat/tools/run/sandbox.ts)). Each call runs in a fresh module with 1000 ms of CPU, a 256 KiB stack and a 64 MiB heap.

A script waits with `await new Promise((r) => setTimeout(r, 4000))`. The wait uses no CPU time and counts toward the call's 121 s. A timer still pending when the script returns or is stopped never fires. If a timer callback throws, or returns a promise that rejects before the run ends, the script ends with that error.

The JSON of its logs and its result together may total 64 Ki (65 536) characters; a larger result answers `error`. The defaults are `DEFAULT_LIMITS` in `src/io/chat/tools/run/sandbox.ts`.

### The yui API

Each window has these namespaces. `help()` prints the blocks of the namespaces the window has, in the order settings, state, info, guide, terminal, plugins, look, threads, letters, waiting, activity (`src/io/chat/tools/run/help.ts`; `src/io/chat/tools/run/yui-run-tool.ts`).

| Namespace | Window |
|---|---|
| `settings`, `state`, `info` | every pet window under Tauri |
| `guide`, `terminal`, `plugins` | every pet window under Tauri |
| `letters` | every pet window under Tauri |
| `waiting` | every pet window under Tauri |
| `activity` | every pet window under Tauri while `privacy.noticing.enabled` is on |
| `look`, `threads` | `main` only |

The browser build has no `yui_run`, so it has none of these.

- `yui.settings.read()` returns the exposed settings document: this character's settings and the global ones.
- `yui.settings.write(patch, { why })` applies a JSON merge patch (RFC 7396) to that document and answers one result per path in the patch. `why` is a string the user reads on the card.
- `why` is normalized to one line, shown on the card, and spoken when it opens the Ask window (not when queued or while busy): up to 200 code points, with no filler emotion, voice direction or filler audio cache. A raw `[SILENT]` keeps her silent, with no pool fallback.
- A character's filler emotion rows are `voice.filler.emotions.<kind>` for the 16 lists and `tool`. Each reads the emotion in use (`"none"` when none); `null` goes back to the default, and the value holds for every filler language. Values are the ten emotions and `"none"`.

#### The state snapshot

- `yui.state.read()` returns the window's one `StateSnapshot`: `time`, `timezone`, `body`, `output`, `frontmost`, `do_not_disturb`, `mood`, `relations`, `together`, `last_together`, `characters`, `running_since`, `permissions` and `decision_model`, plus `threads_waiting` in `main` when a Thread waits.
- `body` is `{ posture, since, for_min, place, holding, mouth, away, position, moving, vrm_id, vrm_label }`. `posture` carries the held posture, `seat` in the armchair, and any `perched_on` window and `edge`.
- `place` is `desktop` or `settings_stage`, `holding` is `quit_pill`, `notepad` or `null`, `mouth` is `taped` or `null`, and `away` is `stepped_aside`, `presenting`, `screen_locked` or `null`.
- `output` is `{ voice, bubble }`: `voice` is `on`, `off` or `unreachable`, and `bubble` is `always` or `voice_only`. `body.position` is the pet window's origin and monitor.
- `mood` is `{ emotion_id, intensity, reason, updated_at, for_min }`, where `intensity` is the decayed band and `for_min` the whole minutes since the write, or `null` when none is in force or the Mood switch is off.
- `together` is `{ first_met_on, day }`, or `null` before the first meeting. `characters` lists every preset with its `open` and `me` flags.
- `permissions.screen_recording` is `granted`, `denied` or `unknown`.
- `yui.info.read()` returns `os` as `"macos"`, `"windows"` or `"other"`, and the `bodies`, `voices` and `monitors` a setting can name, each with its id or index.

A yui call that fails returns its error text as a value. Only a wrong argument throws: each namespace checks its own arguments and throws a `TypeError` whose message starts `yui.<namespace>.<method>:`. The guest reads that as `Error: yui.<namespace>.<method>: …`, because the sandbox hands a host rejection over as a plain `Error`.

##### Decision model

- `decision_model` is `connected`, `off`, `refused`, `used_up` or `unreachable`; it is not sent in the per-turn client context.
- It is `off` while the noticing switch is off or paused, or no accepted key is held for the chosen provider. Otherwise it is the recorded decision health, where `ok` reads `connected`; it carries no provider, address, key or reset time.

#### The doze in the state snapshot

`body.doze` is `{ for_min, woke_min_ago }`, her last doze in the armchair. `for_min` is at least 1. `woke_min_ago` is `null` while she dozes. The key is absent before her first doze and once she leaves the chair.

#### The window push in the state snapshot

`body.window_push` is `{ window, action, ago_min }`, the last window she moved aside at idle. `window` is `Settings`, `Threads` or the other app's name; `action` is `push` or `kick`. The key is absent once the move is 30 minutes old, for a kick that gave a turn of its own, and while that app is on the Excluded apps list.

### Result

A script that returns gives `{ "status": "completed", "result": <value>, "logs": [...] }`. A script that ends without a return gets `"note": "the script returned nothing; end it with return and a JSON value"` beside `result: null`.

A script that throws, runs past a limit, never settles, or returns a value holding a Promise it did not await gives `{ "status": "error", "error": "<text>", "logs": [...] }`.

An uncaught throw reads `Error: <message>`.

`"writes"` lists the answers of every `yui.settings.write` that finished before the run ended, in the order they finished, on completed and error results alike. The key is absent when the run wrote nothing.

A `code` that is not a string answers the same error form with `code must be a string`.

A call marks as failed when its result has `status` `error` or starts with `error:`, such as `error: timed out after 121 s`, the answer when the wait passes.

The wait covers the whole script, including any Settings request inside it. The backend's wait is 125 s ([websocket-transport.md](websocket-transport.md#tool-call-waits)).

A patch that is not an object answers `{ "*": "error: patch must be an object" }`. A `why` that is not a string answers `{ "*": "error: why must be a string" }`. Both are refused before any Settings request is raised.

### Image handles

A yui call that yields an image returns `{ "image": n }` in its place. `yui.plugins.call()` does. Handles count from 1 within the run.

The result carries only the images whose handles appear in the returned value, in ascending handle order. The envelope names them in `"images"`, and the tool result carries those images beside its text (`src/io/chat/tools/run/yui-run-tool.ts`; `images.ts`).

The 64 Ki output cap covers the result and the logs, with each handle counted. Image data is not counted.

### Status

While a script runs, the status label names the namespace of the last yui call that reports: `look`, `threads` or `terminal`. Calls to the other namespaces leave the status label as it is. For `yui.plugins.call(name, …)` the status label names `name`.

Before the first such call it shows `yui_run`, and it keeps the last name until the call ends. The labels are `tool.look` "Looking…", `tool.threads` "Reading Threads…", `tool.terminal` "Using a terminal…" and `tool.yui_run` "Running a script…".

Each report reaches the status label while the call runs, on Chat Completions and WebSocket (`src/io/chat/stream/client-tool-run.ts`; `src/io/chat/websocket/tool-calls.ts`). Reports stop when the call settles or aborts.

On WebSocket, `yui_run` is `localStatus`: unless the turn is stopped or suspended, a backend `tool_status` naming it leaves the status label alone and the client's own run reports the call's states under the calling turn with the call's id (`src/io/chat/tools/run/yui-run-tool.ts`; `src/app/turn/websocket/wire-websocket.ts`).

### Direct and allow rows

Each settings row is `direct` or `allow`. A `direct` row applies its write at once. An `allow` row waits for the user: its path answers only after the user's decision on a Settings request. The `yui.settings.write` result has one entry per path:

| Result | Meaning |
|---|---|
| `ok` | The value is set, applied at once or after Allow |
| `ok: <note>` | The user allowed the path, the value is set, and the user wrote this note |
| `denied` | The user did not allow the path |
| `denied: <note>` | The user did not allow the path and wrote this note |
| `no answer` | The card's 60 s passed, or the turn ended before an answer |
| `error: invalid <path>` | The row refuses the value, or an allowed write finds the value refused when it runs |
| `error: unknown <path>` | The patch names a path no row holds |
| `error: <path> failed to load` | A write rejected before it stored the value |

A note rides every allow path of its request that answers `ok` or `denied`. An allowed path whose write fails keeps its `error: …` result with no note. Direct paths never carry a note.

`help()` lists each row's access, and the settings table itself is in `src/settings/agent-access/rows.ts`.

`bubble.display` is a direct global row holding `"recede"`, `"keep"`, or `"voice_only"` (stored in `yui.bubble-display`, default `"recede"`).

`pace.rest` is an allow row that holds a Rest choice: `hour`, `tonight`, `morning`, `until_off`, `focus_25`, `focus_50`, or `off`. It reads the running choice, or `off` while no Rest or Focus runs. An active-hours off span belongs to one character and reads `off`.

Writing `off` ends the running Rest or Focus, and writing a choice starts it from now. From 00:00 to 07:59 local, `tonight` answers `error: invalid pace.rest`, as the menu does not offer it then. Writing the value the row already reads changes nothing, so it answers `ok` and raises no Settings request.

#### Noticing and speaking reasons

##### Speaking reason rows

`character.speaking_reasons` is a direct row per character holding the whole list, at most 30 rows: `{ id, label, applies, skips, does, timing: "urgent" | "now" | "break", readiness: "low" | "normal" | "high", enabled, by?: "agent", until?: "YYYY-MM-DD", rest_until?: "YYYY-MM-DD", once?: true }`.

`id` holds 1 to 64 characters; `label` holds up to 80, and `applies`, `skips` and `does` up to 500. An enabled row needs a non-blank `label` and `applies`, and a list holding a row whose `until` date is past is refused.

`does` is what she does about it with her own tools before she speaks. `rest_until` is an ISO date; the row is not asked before that local day, and an agent sets it for a reason the user turned down. A stored `rest_until` of today or earlier is dropped when the list is read.

##### Urgent timing

`timing` is `urgent`, `now` or `break`. Only the user sets `urgent`: an agent write may leave a row urgent only when it was urgent under the same id and keeps `applies`, `skips` and `readiness` unchanged, and it does not switch the row on.

It may change `label`, `does` and `rest_until`, switch the row off, or set another timing with any edit. Otherwise the write answers `error: only the user can set timing "urgent"; keeping a row urgent needs applies, skips and readiness unchanged, and enabled not turned on`.

Rows the agent adds or changes get `by: "agent"`; an unchanged row keeps the store's `by`; a row the list leaves out is removed. A stored row whose `until` date passes, or one spent by its one use, is removed.

##### Other noticing rows

`privacy.noticing.enabled`, `privacy.noticing.paused` and `privacy.noticing.send_conversation` are allow rows. `enabled` answers `error: invalid privacy.noticing.enabled` until the chosen provider's key is accepted.

`privacy.noticing.picture_interval_ms`, `privacy.noticing.settle_ms`, `privacy.noticing.away_ms`, `privacy.noticing.break_wait_ms` and `privacy.noticing.response_timeout_ms` are allow rows for the noticing times. Each holds `0` (YUI's default) or a whole number of its unit in range; `0` resets to the default.

Ranges in ms: picture interval 60000 to 3600000 (whole minutes), settle 5000 to 600000 (whole seconds), away 60000 to 3600000 (whole minutes), break wait 60000 to 14400000 (whole minutes), response limit 3000 to 30000 (whole seconds). A value outside the range or part of a unit answers the row's refusal sentence.

Changing that provider's key or address clears its acceptance. `privacy.excluded_apps` is an allow row holding the device-wide list of app names; a list with an untrimmed, blank or repeated name, or more than 64 names, is refused.

The decision model's provider, address, keys and acceptance have no row. A patch naming one answers `error: unknown <path>`, and the document holds none of them.

### Settings request

An allow write raises one Settings request for all of its allow paths. The character's Ask window shows it on its own card, whose title names the character.

Each allow path lists its label and changed values. Then come the `why` (one line, up to 200 code points, spoken when it opens the Ask window, not when queued or busy) and the shared-setting line. Below sit "Add a note", Deny and Allow.

A raw `[SILENT]` keeps her silent with no pool fallback. A missing or blank `why` falls back to the `ask_allow` pool line, or `ask_allow_interject` on a break-off.

The card waits 60 s from its arrival; it queues behind the cards already open. A card that times out, or whose turn stops, answers `no answer` for every allow path, and a note typed but not sent is dropped ([`settings-request.ts`](https://github.com/yw0nam/YUI/blob/main/src/features/ask/wire/requests/settings-request.ts), [`settings-request-card.tsx`](https://github.com/yw0nam/YUI/blob/main/src/features/ask/ui/settings-request/settings-request-card.tsx)).

#### Decision

The user answers with a decision: the paths they allow, and an optional note.

- With one allow path, Deny and Allow each answer on one click.
- With several, each path has its own checkbox, unchecked at first. Allow is disabled while nothing is checked and reads "Allow N" once N are checked. It writes the checked paths and answers `denied` for the rest.
- Deny answers `denied` for every allow path.

"Add a note" opens a field of up to 200 characters, which the card trims. Enter in the field sends Allow N when a path is checked, and Deny otherwise; Shift+Enter starts a new line. The note rides whichever button sends.

After Allow, each allowed path answers `ok`, `ok: <note>` when the user wrote a note, `error: invalid <path>` or `error: <path> failed to load`. The direct paths of the same patch are written before the card and answer `ok`.

### yui.guide

`yui.guide.read(name)` returns one guide as the user reads it: `"controls"` (every gesture, key and button) or `"capabilities"` (what the character can do). The text leaves out the doc's Markdown image lines, which are pictures for the docs site (`readGuide` in `src/io/guide/guide-docs.ts`).

`"artifact-html"` returns the class kit an `html` artifact is written with (`src/io/guide/artifact-html.md`).

Any other name throws, and the script reads `Error: yui.guide.read: name must be "controls", "capabilities" or "artifact-html"` (`createGuideApi` in `src/io/guide/guide-docs.ts`).

### yui_look_screen

`yui_look_screen` runs in every Tauri pet window (`main` and `pet-*`) and returns the captured image.

- `source` is `"front_window"` or `"monitor"` (default); other values return `error: invalid field source` before consent. Combining `monitor` with `front_window` returns `error: monitor cannot be used with front_window`.
- Front-window text reads `screenshot of front_window <app> — "<title>"`, omitting empty or duplicate titles, or bare `screenshot of front_window`.
- `monitor` matches index or name substring (case-insensitive, whole before part). Digits mean index. Omitting it captures her display.
- Unknown or ambiguous `monitor` returns `error: no such display; displays: 0 "<name>", 1 "<name>"`.
- When `privacy.screen_requests` is off, it raises the [Settings request](#settings-request) first. Any user note appends `; the user's note: <note>`.
- Its `why` is shown on the card and spoken when it opens the Ask window (not when queued or while busy): one line of at most 200 code points, with no filler emotion, voice direction or filler audio cache. A raw `[SILENT]` keeps her silent with no pool fallback.
- Deny returns `denied` or `denied: <note>`; timeout (60 s) returns `denied: no answer in 60 s`. Neither captures.
- Screen Recording denial returns `error: screen recording permission is off` without prompting. Other failures return `error: <reason>` using the eleven capture tokens in [Not attached](client-context.md#not-attached), plus `error: screen capture is off` and `error: screen capture failed`.

Client waits 75 s (60 s card + 15 s capture); backend adapters wait 80 s.

### body_action

`monitor` of `move_to` names a display the way `yui_look_screen` takes it. A value that names none answers `not_found; displays: 0 "<name>", 1 "<name>"` and does not move her.

`sit_on_window` matches `app` against the windows' app names in any case, a whole name before a part of one. With no match it answers `not_found; windows: "<app>", "<app>"`, the apps `yui.look.perch_targets()` lists.

### yui.look

`yui.look` is in `main` only. It reads her perch targets; her body state is `yui.state.read()`. Her moves stay with the `body_action` tool, and a screenshot with the `yui_look_screen` tool.

- `perch_targets()` returns the windows she can sit on and the sides of the frontmost window she can peek from. Without an executor it answers `error: unsupported`; a failed read answers `error: <message>`.

### yui.threads

`yui.threads` is in `main` only, the window that creates the Thread client.

- `list(opts?)` lists the user's Threads newest first as text rows: the waiting ones by default, every Thread with `state: "all"`, and one source with `source`. It holds 20 rows, then `(N more)`. Each row shows its last entry cut at 160 characters.
- With `id`, it reads one Thread: its newest 20 entries, oldest first, each cut at 2000 characters (`threads-api.ts`; `thread-text.ts`). An unknown id answers `error: unknown thread: <id>`.
- `search(query)` lists the Threads whose title, label or entry text holds `query`, case-insensitively, newest first, at most 10, each with a `match:` line (`threads-api.ts`; `thread-text.ts`).

A `state` other than `"waiting"` or `"all"`, a `source` or `id` that is not a non-empty string, an `opts` that is not an object, and a `search` query that is not a non-empty string all throw.

A turn's [`threads attached:`](client-context.md#threads-attached) block names the ids of the Threads the user attached to the message.

### yui.letters

`yui.letters` holds this character's letters to the user, in every pet window under Tauri.

- `list()` returns one line per open letter, newest first: `id | written YYYY-MM-DD HH:MM | unread | text`, with `read YYYY-MM-DD HH:MM` once read. The last line is `past letters: <count>`.
- `write({ id?, text })` adds a letter, or rewrites the open letter `id` names, which makes it unread. It answers `ok: <id>`.
- `write` refuses with `error: three letters are open; rewrite or close one`, `error: no open letter has this id`, `error: a letter needs text`, `error: text is longer than 800 characters` or `error: the letter could not be saved`.
- `close(id)` moves an open letter to the past letters and answers `ok`, `error: no open letter has this id` or `error: the letter could not be saved`.

An argument of another type throws. Letters are kept per character under the storage key `yui.letters` (`yui.<id>.letters` for a bound preset). The newest 500 past letters are kept.

### yui.activity

`yui.activity` is in every pet window under Tauri while `privacy.noticing.enabled` is on. The switch is read again at each call: off leaves the namespace out of `yui` and `help()`, and a bound call answers `error: the activity record is off`. Pause keeps it, so what was recorded can still be found.

- `search(query)` returns the recorded windows whose app or title holds `query`, case-insensitively, newest first, at most 20 rows: `YYYY-MM-DD HH:MM | app | title`, in local time. An empty result answers `no activity matches "<query>"`.
- The shell's `activity_search` command leaves out excluded apps and idle gaps, and returns the newest entries first. A failed command answers `error: <message>`, never an empty result.
- A record switched on but not open, such as with no key store or a denied keychain key, answers `error: activity record is not open`.

A `search` query that is not a non-empty string throws. A search result goes to the backend as the tool result, so the model reads the matched titles.

### yui.waiting

`yui.waiting` reads what the character has not spoken to yet, in every pet window under Tauri: the self-started candidates in that window's waiting list, the signal groups its buffers hold, and how that window's own candidates ended. Whether the character takes any of them up is the backend's judgment.

- `list()` returns one short line per waiting entry and per buffered signal group: its id, kind, label, the local clock it came up, and the minutes it has waited. For example `w3 schedule "Lunch" 12:00 local, 40min` and `sig:d-42 signal github/pr_review 12:31 local, 9min`.
- `read(id)` returns one entry in full: the projected waiting item, or the buffered signal group. An unknown id answers `error: unknown waiting item: <id>`.

An entry's id is its waiting-list id, such as `w1`. A group's id is `sig:` and its `event_id`. The list reads both signal buffers and removes nothing, so every group still leaves on its own turn.

An `id` that is not a non-empty string throws.

#### Ended candidates

- `ended(hours?)` returns how that window's self-started candidates ended in the last `hours` (default 24, held to 1..336): `{ summary, counts, held, rows, omitted }`. Each candidate leaves one record when it ends, and one still waiting when the app quits leaves none.
  - `summary` states the counts in one line, such as `14 ended in 24h: 8 spoken, 1 silent, 4 expired, 1 dropped`. `counts` and `held` count each outcome (`spoken`, `silent`, `expired`, `dropped`) and each hold (`dnd`, `gap`, `away`, `cap`) over every record in the window.
  - `rows` lists the newest 40, newest first: `ended`, `kind`, `label` when there is one, `due`, `holds`, `outcome`, and `reason` on an expired or dropped record. `ended` and `due` are local `YYYY-MM-DD HH:MM`, and `omitted` counts the records beyond the 40.

An `hours` that is not a finite number throws, and one outside 1..336 is held to that bound.

### yui.plugins

`yui.plugins` reaches the enabled plugins' tools, in every pet window under Tauri.

- `list()` returns `{ name, summary }` for each enabled tool, plus `skills` — the names of its plugin's skills the `yui_run` description lists — when the plugin has any.
- `describe(name)` returns the tool's description, JSON input schema and the same `skills`, or `error: unknown tool: <name>`.
- `call(name, args?)` runs the tool and returns `{ text, images }`. A `null` `args` counts as absent, and `args` that is not an object throws.
- `add(plugin, opts?)` and `remove(name, opts?)` change the plugins an agent added, after the user's answer on a Plugin request ([Adding and removing plugins](#adding-and-removing-plugins)). The optional `opts?: { why?: string }` leaves `why` unset when omitted or empty `""`.

`call` checks `args` against the tool's input schema before it sends the call. A violation throws `yui.plugins.call: invalid arguments (<location>: <message>)`, followed by the schema (`plugins-api.ts`; `src/features/plugins/io/first-violation.ts`). A schema the check cannot read is not checked, and the call goes to the server.

### Adding and removing plugins

`add` and `remove` first raise a Plugin request: a card in the Ask window with Deny and Allow. The add and update cards name the launch commands, files and key names. The remove card names the plugin and its description, and says any keys saved for it are deleted too (`src/features/ask/ui/plugin-request/plugin-facts.tsx`).

When `add` or `remove` passes `why`, the card quotes it on one line, up to 200 code points, immediately below the facts box, and speaks it when it opens the Ask window (not when queued or while busy).

The card waits 60 s from its arrival; it queues behind the cards already open. A card that times out answers `denied: no answer in 60 s`.

#### Arguments

`help()` prints the signatures of `add` and `remove`. The limits it does not print follow. `name` is 1 to 64 lowercase letters, digits and `-`, and `description` is 1 to 300 characters. `mcpServers` holds 1 to 4 servers.

A non-object or array `opts` throws `Error: yui.plugins.<add|remove>: opts must be an object`; a non-string `opts.why` throws `Error: yui.plugins.<add|remove>: why must be a string`. QuickJS hands the host's `TypeError` to the guest as a plain `Error`.

`files` holds at most 64 files, each at most 256 KiB, 1 MiB in all. `secrets` holds at most 16 key names, which are uppercase letters, digits and `_`, other than `PATH` (`src-tauri/src/mcp_host/agent/spec.rs`). A wrong type throws, as the other `yui.plugins` methods do. A value past a limit answers `invalid <field>: <why>`.

#### Secrets and updates

`secrets` lists key names, never values. The card shows a password field for each, and Allow waits until every key not saved yet has a value. Only declared names travel with Allow, and a value is at most 4 KiB. No answer returns a value, and a log line writes each value as `[secret]`.

When the name is already an agent plugin, `add` asks as an update and replaces the plugin. A saved key the update still declares keeps its value unless the user types a new one on the card; a key the update no longer declares is deleted (`src-tauri/src/mcp_host/agent/spec.rs`).

After a put, the `add` answer waits up to 1 s for the snapshot event that reaches its revision, then reads the snapshot itself (`src/features/plugins/io/plugin-changes.ts`). `remove` returns `removed` with no wait.

#### Answers

| `add` answer | Meaning |
|---|---|
| `running: <n> tools (<names>)` | Every server started, and its tools are listed |
| `starting: <names> (call yui.plugins.list() again later)` | A server still starts when the 45 s deadline after Allow ends |
| `failed: <server> <phase>: <reason>`, then `log:` and the log's last lines | A server did not start; the phase names the step that stopped |
| `denied` | The user did not allow |
| `denied: no answer in 60 s` | The card expired |
| `changed while waiting` | The plugin changed while the card waited |
| `timed out` | The host ran past the deadline before it started the change |
| `error: id taken` | A local or Catalog plugin holds the name |
| `invalid <field>: <why>` | The spec breaks a limit; checked before the card, except a secret value, which is checked after Allow |
| `error: <text>` | Any other refusal, with the host's text |

| `remove` answer | Meaning |
|---|---|
| `removed` | The plugin, its folder, its data and its saved keys are deleted |
| `error: unknown plugin: <name>` | No plugin of that name is listed |
| `error: not added by an agent` | The plugin came from a folder or the Catalog |

`remove` also answers `denied`, `denied: no answer in 60 s`, `changed while waiting` and `timed out`, as `add` does.

### The lists in the descriptions

The `yui_run` description lists the enabled plugin tools and plugin skills, and it changes with the MCP host snapshot (`src/io/chat/tools/run/yui-run-tool.ts`; `src/features/plugins/io/plugins-api.ts`).

- The tools follow `Plugin tools, run with yui.plugins.call:`, and the skills follow `Plugin skills, read with help("plugin:<name>"):`. Each entry reads `<name> — <text>`, or the name alone when the text is empty, and entries are joined with ` · `.
- The built-in `add-plugin` skill is always the last skill entry, even with no plugin enabled (`src/io/mcp-host/enabled-plugins.ts`).
- A tool's summary is its non-empty `io.github.yw0nam.yui/summary` meta. Without one, it is the first sentence of its description's first paragraph. Every summary is cut at 100 characters.
- A skill's description is cut at 1024 characters.

The description is read once per turn, when the turn builds its declared tools, so a plugin turned on or off shows on the next turn. WebSocket sends it in `hello.tools` and again in a `tools` frame on every snapshot change.

### Which names resolve

A plugin tool name resolves against the newest snapshot when the call runs (`plugins-api.ts`; `src/io/mcp-host/enabled-plugins.ts`).

Thirteen client-tool names and the skill name `add-plugin` are reserved. `src/contract/builtin-client-tools.json` lists `address_character`, `body_action`, `generate_express`, `rate_relation`, `set_mood`, `show_artifact`, `yui_edit_file`, `yui_exec`, `yui_look_screen`, `yui_read_file`, `yui_run`, `yui_search_files` and `yui_write_file`, and the MCP host hides a plugin tool that takes one of them.

The built-in skill holds `add-plugin`, so the host hides a plugin skill of that name (`src-tauri/src/mcp_host/snapshot.rs`). Plugins resolve in enable order (`enabled_seq`), so the plugin enabled earlier keeps a name two plugins share.

The hidden entry leaves the tools and skills lists, and `yui.plugins.describe` and `call` see it as absent.

### Result of a plugin call

`yui.plugins.call` answers the MCP `tools/call` result as `{ text, images }`. Text blocks are joined with one newline. An image block becomes a `data:<mimeType>;base64,<data>` URL, which the run turns into a handle, and any other block is its JSON (`src/features/plugins/io/plugin-result.ts`; `src/io/chat/tools/run/bind-namespace.ts`).

`isError: true` prefixes the joined text with `error: ` unless it already starts with `error:` or `unknown:`, so a plugin's own error text keeps one prefix.

A failure of the call itself answers `{ text: "error: <text>", images: [] }`: `error: unknown tool: <name>` when no enabled plugin holds the name, `error: plugin tool timed out after <n> ms`, `error: plugin tool cancelled`, or a server's own error string.

### Waits and cancel

| Call | Client wait | Host deadline |
|---|---|---|
| `yui.plugins.call` | none of its own: the run's 121 s bounds it | the tool's `_meta["io.github.yw0nam.yui/wait_ms"]`, 30 s by default and 120 s at most |
| `yui.plugins.list`, `describe` | none: they read the snapshot | none |

A stopped turn or an ended run cancels the host call. `yui.plugins.call` sends the call's id to `plugin_host_cancel` when its signal aborts, and the host sends `notifications/cancelled` to the server with the reason. A cancel that arrives before the call registers stops it when it registers.

A turn stopped before the call started answers `{ text: "error: turn stopped", images: [] }` and sends nothing.

### Status and consent

For Plugin tools, no call asks the user again: enabling the plugin in settings records consent for its folder, and the host starts its servers and publishes its tools only while that consent holds. A plugin whose folder moved after the user enabled it starts no server, so its names answer `error: unknown tool: <name>`.

Each Plugin tool call carries the preset id of the calling window: the host sends it in the `tools/call` request's `_meta["io.github.yw0nam.yui/preset"]`, so a plugin tool knows which character called it.

### `help("plugin:<name>")`

`help` is async, so `return help()` answers the API text, and `help()` returns a Promise to `await`. The text ends with the nine usage rules. Rule 9 sends a script to `help("plugin:<name>")` before a plugin's tools, and to `help("plugin:add-plugin")` before `yui.plugins.add` (`src/io/chat/tools/run/help.ts`).

`help("plugin:<name>")` returns the plugin skill's text, which the host reads through `plugin_host_skill` (`src/io/chat/tools/run/help-topic.ts`; `src/io/mcp-host/mcp-host.ts`). An absent topic (`undefined` or `null`) returns the API text. Any other topic that is not a string starting with `plugin:`, and a `plugin:` topic in a window without plugins, throws the TypeError `help: topic must be plugin:<name> or plugin:<name>/<file>.md`.

#### Lookup order

`help("plugin:<name>/<file>.md")` returns a file of that skill's folder (`src-tauri/src/mcp_host/skill_doc.rs`). A topic resolves in this order: an exact declared skill name, then the built-in `add-plugin` (exact, or `add-plugin/<file>.md`), then the longest declared skill name followed by `/` (`src-tauri/src/mcp_host/host.rs`).

A refused topic does not throw: `help()` resolves to `error: ` and the host's text (`src/features/plugins/io/plugins-api.ts`).

- `unknown plugin skill: <topic>` when no declared skill matches, followed by `; skills: ` and the names the `yui_run` description lists.
- `invalid skill file: <name>/<path>` when the path is not one or two parts of letters, digits, `.`, `_` and `-` (never `.` or `..`) ending in `.md`. It also answers a symlinked folder or file, a file that is not regular, one over 256 KiB, or one that is not UTF-8 text.
- `unknown skill file: <name>/<path>` when the file is missing.

Both texts lose their frontmatter. An inline link without a title whose target, read from the served file's folder, meets the path rules and the size limit above becomes `[text](help("plugin:<name>/<path>"))`. An image's own target, autolinks, reference links, a target written with escapes, and anything inside code stay as written.

### yui.terminal {#terminal-tools}

The Rust shell runs each Terminal in a PTY, and every pet window under Tauri reaches them through `yui.terminal`. Opening a Terminal and closing one the calling preset opened run without asking the user.

- `open({ cwd? })` starts in `cwd`, or in the home folder when `cwd` is absent or no folder, and answers `opened <id> (<title>)`, or an error such as `error: too many terminals (16 open); close one first`.
- `list()` answers one line per terminal: `<id> | <owner> | <title> | running or exited <code> | access: <preset id or none>`, or `no terminals`.
- `read(id, { lines? })` answers the untrusted-content line, then `<id> (<title>), <status>`, then the rendered screen: the last `lines` rows, 100 by default and 500 at most, with trailing blank rows dropped. The text is cut to 32 KiB, and `[cut]` comes first when it is cut.
- `write(id, text, { enter? })` writes `text` as given, so `"\u0003"` sends Ctrl-C, and appends `\r` unless `enter` is false.
- `close(id)` closes a Terminal the calling preset opened, and answers `error: not your terminal: <id>` for another preset's.

#### Allow and cancel

A read or write on a Terminal the calling preset has no access to asks the user for Allow. The Allow card counts down its 60 s, and Deny answers `denied`. No answer in 60 s answers `denied: no answer in 60 s`.

Allow gives that preset access until the user presses Take back, or until another preset's request is allowed, which moves the access to that preset. Take back clears the access. A write records its first line, trimmed, as the Terminal's last command, which the access line shows.

Reads and writes have no client wait of their own, and the run's 121 s bounds them. A stopped turn, or a run that ends, cancels a waiting read or write through `terminal_tool_cancel`, and the call answers `error: turn stopped`.

## yui_read_file

Reads a local file and returns its text to the model, lists a directory, or returns a PNG or JPEG image. Every Tauri pet window (`main` and `pet-*`) declares it; the browser build does not.

### Arguments

| Argument | Shape |
|---|---|
| `path` | A string: an absolute file or directory path, or one that starts with `~/` |
| `offset` | An integer: the 1-based first line, or first directory entry. Defaults to 1 |
| `limit` | An integer: the most lines or directory entries to return |
| `why` | A string: her spoken line when the Ask card opens (also shown on it) |

### Result

A text file returns its lines as `<line number>\t<line>`, with no other wrapper. `offset` and `limit` page the lines.

A directory returns one sorted row per entry, the name JSON-quoted: `[dir] "…"`, `[file] "…"` or `[link] "…"`. An empty folder returns `(empty directory)`, and an offset past the end returns `(offset <n> is past end of directory; <m> entries)`.

A PNG or JPEG returns `Image (<mime>, <w>x<h>, <bytes> bytes)` as the text and the image as one data URL. An image refuses `offset` and `limit`.

### Limits

- Text: `limit` defaults to 200 lines and caps at 1000. The body caps at 32 KiB, then `[truncated; use offset=<n> to continue]` follows.
- A first line longer than 32 KiB is cut and marked `[line cut at 32 KiB]`, and the continuation offset is the next line.
- A directory page holds at most 200 entries, in 32 KiB. A cut listing ends with `[truncated; use offset=<n> to continue (<m> remaining)]`.
- An image is at most 2 MiB and 16 megapixels. Other binary or non-UTF-8 files answer `error: unsupported file type`.

### Refusals

`~` and `~/…` name the user's home folder; the Ask card and the result show the full path (`src-tauri/src/home_path.rs`). `~user` is not a path here. The other file tools, `yui_exec`'s `cwd` and `yui.terminal.open` read `~` the same way.

A path that is relative, empty, holds a NUL byte or holds a `..` component is refused with an `error: ` message. So is a missing path.

A symlink as the last part of the path is followed while its target stays inside the folder the preset can read. It answers `error: refused to follow symlink` when the target leaves that folder.

A symlink inside a searched folder is skipped, never followed, and a search whose starting path is a symlink that leaves the folder answers `error: refused to follow symlink`.

When no folder the preset can read contains the path's parent, the Access request names a folder ([Folder access](#folder-access-commands-and-the-ask-card)): the path itself when it is a directory and not a symlink, otherwise its resolved parent.

A symlink whose target leaves that folder still answers `error: refused to follow symlink` after Allow.

A FIFO or other special file answers `error: unsupported file type` on a read, and a search skips it.

## yui_write_file

Creates or overwrites a local UTF-8 text file. Every Tauri pet window declares it; the browser build does not.

### Arguments

| Argument | Shape |
|---|---|
| `path` | A string: an absolute file path, or one that starts with `~/` |
| `content` | A string: the UTF-8 text to write |
| `why` | A string: her spoken line when the Ask card opens (also shown on it) |

### Result

`wrote <n> bytes to <path>`. Folders of the path that do not exist are created before the file, once the access is granted, and stay when the file cannot be written. A path that runs through a file, or through a symlink whose target is missing, answers `error: parent is not a directory`.

### Limits and refusals

`content` is at most 32 KiB per call; more answers `error: content is larger than 32 KiB`. A `path` or `content` that is missing or not a string answers `error: <key> must be a string` before Rust runs.

A path that is relative, empty, holds a NUL byte or holds a `..` component is refused with an `error: ` message. A symlink as the last part answers `error: refused to follow symlink`, a directory or other non-regular file answers `error: not a regular file`, and a read-only file answers `error: file is read-only`.

The write commits through a temporary file in the same folder and an atomic replace, and an existing file keeps its permissions.

The first write inside a folder the preset cannot edit asks in the Ask window for `Read & edit` in that folder for the session ([Folder access](#folder-access-commands-and-the-ask-card)). For a folder that does not exist yet, the Ask card names that folder, not the one above it, and nothing is created before Allow. A read grant alone never releases a write.

## yui_edit_file

Replaces one exact, unique substring in a local UTF-8 text file. Every Tauri pet window declares it; the browser build does not.

### Arguments

| Argument | Shape |
|---|---|
| `path` | A string: an absolute file path, or one that starts with `~/` |
| `old_string` | A string: the exact text to replace |
| `new_string` | A string: the text that replaces it |
| `why` | A string: her spoken line when the Ask card opens (also shown on it) |

### Result

`edited <path>`. The file must exist, or the call answers `error: file does not exist`.

### Limits and refusals

The source file is at most 1 MiB, or the call answers `error: file is larger than 1 MiB`. `old_string` plus `new_string` is at most 32 KiB, or `error: edit strings are larger than 32 KiB`. An empty `old_string` answers `error: old_string must not be empty`, and a source that is not UTF-8 answers `error: unsupported file type`.

No match answers `error: old_string not found`; more than one answers `error: old_string matched <n> times; provide more context`.

A `path`, `old_string` or `new_string` that is missing or not a string answers `error: <key> must be a string` before Rust runs. The target refusals, the atomic commit and the `Read & edit` Ask are the same as [yui_write_file](#yui_write_file).

## yui_search_files

Searches file names and UTF-8 lines under a local folder and returns the hits. Every Tauri pet window declares it; the browser build does not.

### Arguments

| Argument | Shape |
|---|---|
| `path` | A string: an absolute directory path, or one that starts with `~/` |
| `query` | A string: the text or pattern to find. An empty query is refused |
| `regex` | A boolean: treat `query` as a Rust regular expression. Literal text by default |
| `why` | A string: her spoken line when the Ask card opens (also shown on it) |

### Result

A file-name hit is one row `F\t"<path>"`, the path relative to `path` and JSON-quoted. A line hit is one row `L\t"<path>"\t<line number>\t<preview>`, the preview cut at 200 characters.

No hit answers `No matches.`. A search cut at 5 000 files with no hit answers `No matches in first 5000 scanned files (search truncated).` Hits cut at 100 or 32 KiB end with `[results truncated; refine your query]`.

When nothing was found and a hidden folder was left out, the answer goes on: `Hidden folders were left out; search one by giving it as path.`

### Limits

The walk covers at most 5 000 files and returns at most 100 hits in 32 KiB. It goes folder by folder, the nearest first, each in name order. It skips symlinks, FIFOs and other special files, files over 1 MiB, and non-UTF-8 or NUL-containing files.

It also skips hidden folders, `node_modules` and `target`. A hidden folder has a name that starts with `.`, or the system's own mark: Finder's hidden flag, as on `~/Library`, or the hidden attribute on Windows. The folder given as `path` is always searched, and a hidden file is searched like any other.

An unreadable starting folder is an `error: ` message; an unreadable folder below it is skipped. An invalid pattern answers `error: invalid regex`. A folder the preset has no Folder access to asks the user, as `yui_read_file` does.

## yui_exec

Runs one non-interactive shell command in a local folder. Every Tauri pet window declares it; the browser build does not.

### Arguments

| Argument | Shape |
|---|---|
| `command` | A string: the shell command line |
| `cwd` | A string: the absolute folder to run in, or one that starts with `~/` |
| `timeout_ms` | An integer: 1 to 60000, default 30000 |
| `why` | A string: her spoken line when the Ask card opens (also shown on it) |

A `command` or `cwd` that is missing or not a string answers `error: <key> must be a string`, and a `timeout_ms` that is not an integer answers `error: timeout_ms must be an integer`, both before Rust runs.

### Result

The result is one JSON object: `{ "exit_code": <number or null>, "timed_out": <boolean>, "stdout": "<text>", "stderr": "<text>", "truncated": <boolean> }`.

Unix runs the command with `/bin/sh -c` and Windows with `cmd.exe /d /s /c`; stdin is empty. On macOS the command runs with the login shell's `PATH`.

### Limits and markers

The runner kills the command's process tree after every wait, a normal exit included, and on a timeout or Stop. A timeout answers `timed_out: true` with `exit_code: null`.

On macOS and Linux the command runs under a guard process of the app. When the app ends without quitting (a crash or a force quit), the guard kills the command's process group within about a second. A command that moved itself to another process group or session is not reached, as on a timeout or Stop.

Each stream keeps 16 KiB and the two hold 32 KiB together, cut at a UTF-8 boundary. A cut stream ends with `[output truncated at 16 KiB]`; a stream whose reader outlived the command past the 2 s drain ends with `[output cut: a background process outlived the command]`. Either marker sets `truncated: true`.

The default timeout is 30 s and the maximum after approval is 60 s.

### Errors

The model can see these errors:

- `error: cwd is not a directory` when `cwd` is not a directory.
- `error: command cancelled` when the call is stopped and its process tree killed.
- `error: the Run once answer was used, stopped or expired` when a retry redeems a Run once answer it no longer holds.
- `error: call id already running` when the same call id is already running.

### The four-answer Ask

A call with no Command allowance and no All commands mode for this preset records a pending request in Rust and shows the command Ask card. It shows the starting folder, the command, the optional `why`, and the line "This command runs with your account's permissions. It can change or delete files outside this folder and use the network."

- Deny answers `denied`, or `denied: <note>`, and runs nothing.
- Run once runs the held call once and stores nothing.
- Don't ask again for this command adds a Command allowance and runs the call.
- Allow every command until I quit… opens an in-place warning step; confirming Allow until I quit YUI sends `allow_all`, turns on All commands for this preset, and runs the call.

Run once is a one-shot bound to the request id, and only the tool's retry redeems it. A later matching call without an allowance asks again.

### Command allowance

A Command allowance is this preset's session right to run one exact command in one folder without the Ask. A later call skips the card only on an exact command and canonical cwd match; there is no prefix, regex or shell parsing. Take back, Take back all, Start fresh and quitting YUI end it, while a window close does not.

Settings › Connection lists each allowance under Files and commands as the command over `<preset> · this exact command in <folder>`.

### All commands

All commands is one preset's session right to run any `yui_exec` command in any folder without the Ask, with the user's account permissions. It turns on only from the command Ask card's warning step and stays in Rust memory only; quitting YUI clears it. Other characters still ask, and file tools still ask per folder.

Confirming `allow_all` also releases every other waiting `yui_exec` Ask for that preset whose deadline has not passed, each as a call-bound Run once so turning the mode off right after does not drop an already-approved command. Non-exec Asks and other presets' Asks stay pending.

Her status label shows a warning cue (`All commands on` with `Turn off`) while on. Turn off, Take back or Take back all in Settings › Connection, Start fresh, or quitting YUI ends it. Turn off and Take back make the next call ask again and leave any running command running.

### Stop and cancel

Stop sends `local_exec_cancel {callId}` and the runner kills the process tree; the tool answers `error: turn stopped`.

### Waits

The tool waits 130 s on the client: a 60 s Ask, a 60 s run at most, and 10 s for the 2 s drain and the IPC. The backend adapters wait 135 s.

## Folder access, commands and the Ask card

### Asking

The first ungranted read, write or edit under a folder records a pending Access request in Rust and sends no result. A read asks for `Read` in that folder for the session; a write or edit asks for `Read & edit`. The client shows an Ask card in that pet window's Ask window, and the user answers Allow or Deny.

The card carries the folder, the target path when it differs, and the optional `why`, and counts down 60 s. Only that pet window's Ask window answers it.

A command request uses the command card instead: the four answers, Run once, Command allowance and All commands are in [yui_exec](#yui_exec). It asks for the command, never for a folder grant.

### Dropped files

A file or folder the user dropped onto a character window and sent is readable from that turn on, with no Ask. `yui_read_file` reads the dropped file, and `yui_read_file` and `yui_search_files` work under the dropped folder. An Ask-granted parent folder replaces the narrower dropped rows inside it.

A write inside a dropped folder still asks: a read grant never releases a write.

The grant is a session row beside an allowed folder. Take back, Take back all, Start fresh and quitting the app end it.

### Outcomes

Allow on a read gives the preset `Read` in that folder for the session, and its other pending reads under the folder also go ahead.

Allow on a write or edit gives `Read & edit`, which also releases pending reads and writes under it and supersedes narrower `Read` and `Read (dropped)` rows inside it. A read answer leaves a pending write pending.

The tool retries its operation once.

Deny answers `denied`, or `denied: <note>` when the user adds a note of at most 200 code points. No answer in 60 s answers `denied: no answer in 60 s`; the card shows `Time ran out, so access was not granted` and the client raises the `Access timed out` notice. A stopped turn answers `error: turn stopped`.

A retry that needs access again answers `error: access was not granted`. An `error` result is Rust's message unchanged, which already starts `error: `. A system refusal answers `error: OS denied access to <path>`; a file-permission refusal answers `error: permission denied: <path>`.

### Take back

`Settings → Connection` lists each Folder access with Take back. Take back ends that access, Take back all ends every one, and Start fresh clears the preset's access before the new session. The next read, write or edit under a folder whose access ended asks again.

### Waits

The four file tools run for 70 s on the client and 75 s on the backend adapter, and `yui_exec` for 130 s and 135 s. A client wait that passes answers `error: timed out after <n> s`; a backend wait that passes answers `error: no reply from the client within <n> s` ([websocket-transport.md](websocket-transport.md#tool-call-waits)).

### show_artifact

`show_artifact` renders one read-only sheet beside the owning pet window without taking OS focus. It runs with `panel: "none"`, `localStatus: true`, `waitMs: 15_000`, and `oneWay` unset so errors always return to the model.

#### Arguments and results

- Required fields: `title` (non-empty, max 120 chars), `kind` (`markdown`, `code`, `text`, or `html`) and `content` (non-empty, max 16,384 UTF-8 bytes), unless `artifact_id` alone opens an offered sheet.
- Optional fields: `language` (only for `kind: "code"`, matching `/^[a-zA-Z0-9_+#.-]{1,32}$/`), `artifact_id` (non-empty, max 80 chars; updates an open sheet in place, and the same kind keeps the scroll position; alone, it opens a held offered sheet) and `open` (default true).
- Unknown fields return `error: unknown field <key>`. Invalid fields return `error: invalid field <name>`. Oversized content returns `error: artifact exceeds 16 KiB limit (<n> bytes)`.
- `html` takes a body fragment written with the kit that `yui.guide.read("artifact-html")` returns: 12 classes, theme variables, `--v` bar values, plain SVG shapes and plain elements (headings, lists, tables, links).
- Scripts, `<style>`, free CSS, images, form controls and other classes are stripped from an `html` fragment (`sanitizeArtifactHtml` in `src/features/artifacts/io/artifact-html.ts`). The result names up to eight of them: `ok: shown <id> (stripped: <img>, class "card"; see yui.guide.read("artifact-html"))`. The same note follows `ok: offered <id>`.
- An `html` fragment with nothing left opens no window and returns `error: nothing to show after stripping <names>; see yui.guide.read("artifact-html")`, or `error: nothing to show; see yui.guide.read("artifact-html")` when nothing was stripped.
- Success waits for the page's `presented` acknowledgment for the active generation and version and returns `ok: shown <id>` or `ok: updated <id>`. Open or delivery failure cleans up the failed window and returns `error: couldn't open artifact window`.

#### Offering a sheet

On a `focus.ended` turn while its break runs, `open: false` holds the sheet closed and returns `ok: offered <id>`; the same `html` stripped note follows it. A wrong type returns `error: invalid field open`.

A second offer in the same break is refused with `error: open false works once per break, on the reply to a Focus that ended`, unless a new `focus.ended` turn replaces one whose buttons never showed. Without a turn id, a break, or a `focus.ended` turn it is refused the same way.

When her line ends, two actions show under it for 60 s. An interrupted line shows none, and the unified chat window shows none: the user says yes in words.

After 60 s the buttons go; the sheet stays held until it is opened, declined, interrupted, reset, or the break stops.

#### Opening the held sheet

Show it opens the sheet with that id, without a turn, and Not now hides the bubble and drops it. A later `show_artifact` with only the offered `artifact_id` opens the held sheet too, before or after 60 s, and returns `ok: shown <id>`.

A full call with the offered id shows what it carries and notes the offer opened. An id-only call with no such held sheet returns `error: no offered sheet has this id; send title, kind and content`.

During a Focus, a `show_artifact` call from a turn YUI did not open over the WebSocket transport is refused whatever `open` says: `error: a Focus is running; keep the sheet and offer it when the Focus ends`.

## Backend capability

A screenshot from `yui_look_screen` needs an image-capable model and provider on the backend.

Cue delivery over a request transport needs an endpoint that serves the declared tool back as a call. A plain OpenAI-compatible server (e.g. vLLM) does this, on Chat Completions as `delta.tool_calls` fragments.

On Chat Completions every declared schema rides every request, and the model reads it on every turn.

### Hermes api-server

The Hermes api-server does not pass a request's `tools` to its model on either transport, so its backend receives `body_action`, `rate_relation`, `set_mood`, `show_artifact`, `address_character`, `yui_look_screen`, `yui_read_file`, `yui_write_file`, `yui_edit_file`, `yui_search_files`, `yui_exec` and `yui_run` on the WebSocket transport only. `generate_express` is not declared on WebSocket: its cues ride the `render` and `speech` segments.

Its `/v1/chat/completions` surfaces no tool calls and emits a `hermes.tool.progress` telemetry event with name and status.

## Adding a tool

① Export a `create<Name>Tool` factory from `src/io/chat/tools/` that returns a `ClientTool`. `client-tools.ts` holds the registry and the `ClientTool` type, one file per tool otherwise. Set `oneWay: true` only on a tool whose result tells the model nothing, and `failed` on a tool whose failure results do not start with `error:`.

The description's first sentence says what the tool does or when to use it, within 80 characters, because a backend may list a tool by that sentence alone. A limit the model cannot see from a result, such as folders a search leaves out, is stated after it.

② Add the tool to the list `createClientTools` returns in `src/io/chat/tools/client-tools.ts`. `src/app/turn/wire-dispatcher.ts` declares that list on every turn. A tool that needs a handle only one window owns joins the array that window hands to `createClientTools`, as the avatar tools do; the WebSocket declares that array in `hello.tools`.

③ Add its row to the catalog table at the top of this page. `src/io/chat/tools/client-tools.test.ts` fails while a tool in that list has no row.

④ A read or action on YUI's settings, state, info or a namespace joins the `yui` API: a namespace module with a `create<Name>Api` factory, given to the window in `src/app/turn/pet-window-tools.ts`, and listed in the help order in `src/io/chat/tools/run/yui-run-tool.ts`. It gets no tool of its own. An action that performs a reply is a declared tool, added as in ①–③.
