# What it does

## Connection

- Serves `ws://<host>:<port>/ws`. The client sends `hello` with its key, its `chat_id` and the vocabulary it can render; the plugin answers `ready` and keeps the socket open.
- States `max_turn_bytes` of 4 MiB in `ready`, so the client may put the turn's screenshot and the user's attached images on the `turn` frame.
- The plugin accepts a `turn` frame up to that size and every other frame up to 256 KiB, except a `tool_result` with a non-empty list of image data URLs, which also has the 4 MiB cap.
- The plugin stores each turn image as a cached file and hands its path to the gateway with the turn; an image it cannot decode or store is left out and the turn is still handled.

## Turns

- Turns the `turn` frame into a gateway message: the rendered `client_context` block, a blank line, then the user's utterance.
- Names the most recently arrived turn — open or joined — in every reply of a run, and clears the name when the turn ends.
- A turn the gateway runs inside a turn it interrupted ends first, and the interrupted turn ends behind it.
- A turn whose text the gateway takes into a turn already running on the same chat ends when that turn ends, and every frame the plugin sends after that turn arrives names its id.
- Only a text-only turn is taken into a running turn: a turn that carries images waits for the running turn or interrupts it, by the gateway's busy-input setting.
- A turn the gateway started on its own, such as a cron result, carries an id the plugin mints, of the form `hermes-<n>`, counted per gateway process.

## Playback and audio

- Accepts `playback` frames with `ended: "failed"` after `ready`.
- A failed frame for a turn the adapter closed with an `error` frame writes one log line and starts no gateway message.
- A failed frame for another turn starts one gateway message with a one-line notice naming the turn, `internal=True`, `reply_expected=False` and `allow_gateway_control=False`, from the same direct-message source as a client turn.
- Other outcomes are malformed frames and are dropped with a warning.
- Playback notices use no held-report queue; they arrive over the connected socket.
- Never delivers audio, images, video or files.
- `voice.auto_tts` is off for this platform, and the audio a `/voice all` chat still makes is discarded.
- The client speaks the reply itself.

## Express cues

- Registers `generate_express`, whose enums are the emotion ids and motion ids the client published, and whose `voice`, when the chat published a voice schema, takes that schema's shape.
- The model calls it once per reply, listing every cue in speaking order and naming the sentence each one belongs before.
- An id outside the vocabulary is dropped, and so is a `voice` that fails the chat's schema or arrives where the chat published none.
- A published `motion_hold` of `sitting` or `peeking` drops `motion_id` with a warning naming the held pose.
- The cue keeps its other fields under `accepted`, its result warns with the first violation and carries the chat's schema when it has one.
- A published schema outside the subset leaves the tool with no `voice`.
- When the client published emotion ids, `generate_express` offers `strength` (`low`, `medium`, `high`) on each cue. It sets how strongly the cue's `emotion_id` shows: send it with `emotion_id` in the same cue, and omit it for the full expression.
- A `strength` outside `low`, `medium` or `high`, or sent with no applied `emotion_id` in the same cue, is dropped with a warning in the tool result.
- The warnings read `strength '<value>' is not low, medium or high (dropped)` and `strength needs an emotion_id in the same cue (dropped)`.

## Speech

- Sends the answer while the agent writes it: each finished sentence leaves as a `speech` frame carrying every cue whose `sentence` opens it, or else the next cue that names no sentence.
- A sentence goes out as the gateway sends text, with media tags, image links and paths of local files taken out, and a sentence those leave empty is not spoken at all.
- The reply the gateway sends then leaves as a `render` frame carrying the sentences not yet sent, each with the cues that landed on it, and cues left over after streamed speech still play.
- A reply that does not continue the streamed text renders whole.
- A turn the agent answers with `[SILENT]`, or with nothing, closes with no speech, and the cues it placed still play.
- Every turn reaches the gateway with `reply_expected=False`, so the gateway leaves a bare `[SILENT]` silent on a turn the user typed too.

## Streamed answer

- Reads the answer from the gateway's `on_stream_delta` hook, so the gateway's `streaming` setting does not apply to this platform.
- The hook names no chat, so the answer streams to the sole connected client.
- Text a background review streams is not spoken.
- The gateway drops a newline that opens a streamed chunk, so a line that does not end in a CJK terminator runs into the next line with no space between them, and a cue that names that next line plays later in the reply.
- A provider retry in the middle of an answer streams its text again, so `speech` frames can repeat sentences.
- Deltas the gateway's hook queue drops under load leave a gap, and the `render` can then repeat the whole answer.
- A hook queue that falls a whole turn behind speaks that turn's text under the next turn.

## Reasoning and usage

- Streams the agent's reasoning to the client as `reasoning` frames, coalesced to one frame per 100 ms.
- The `render` frame carries the reasoning written so far for its turn, which on the reply that ends the turn is the whole text.
- The gateway offers the live tokens only while `plugins.stream_reasoning_deltas` is `true`; with it off, the `render` frame carries no `reasoning`.
- Carries the token usage of the turn's last LLM call in the `usage` field of its `turn_end` frame, taken from the gateway's `post_api_request` hook.
- `input_tokens` is the hook's `prompt_tokens`, the whole prompt including cached tokens, so `total_tokens` measures how full the context is.
- The plugin keeps the latest call per chat, attributes it to the chat of the turn in flight as the reasoning hook does, and clears it when the frame is sent.
- A turn with no call, a call from another platform or a delegated child, and a call whose usage lacks one of the three figures send no `usage`.

## Clients that are away

- Never holds a `speech` frame for a client that is away.
- A client that disconnects mid-answer, or connects while a turn runs, gets the rest of that turn in its `render`.
- The same holds for a turn whose text streams while no single client is connected, while the reset acknowledgement is still unspoken, or after a `speech` frame fails to send.
- Holds reports that arrive while the client is away, up to forty, and delivers them as one turn when it connects again.
- A reply that finishes while the client is away is held the same way and sent first when it reconnects.
- Both live in memory, so a gateway restart while the client is away drops them.

## Gateway text and notices

- The plugin logs and never renders the text the gateway writes for itself: the busy acknowledgement when a turn lands mid-run, every status notice, and the warnings the gateway raises during a turn (deferred compression, a failed background task, a stuck run, a failed media send).
- The same holds for the restart, startup and shutdown pings, which the plugin turns off for this platform.
- A notice Hermes raises while a turn is open, such as a plugin update or a credit warning, is logged and not rendered.
- A notice with no turn open is rendered, and so is every notice while a `/login` is running, because its link, its code and its result arrive the same way.
- What the agent writes before a tool call, its final reply, and its answer to a delegation report all render as usual.
- The gateway's notice that a turn failed depends on the client.
- A client whose `hello` lists `error` in `accepts` gets it as an `error` frame carrying its text as one line, and nothing renders it; each open turn of the chat ends with its `turn_end`, `error` frame first.
- A client that lists no `error` gets it rendered in the same shape as the agent's words, and the failed turn ends behind it with no `error` frame.
- A failed turn that gets no notice ends with `turn_end` alone.

## Delegations and tool status

- The hooks that carry reasoning, streamed speech, tool status, token usage and delegations register at plugin load, at every turn start, and one second after a Hermes plugin reload dropped them.
- Sends a `delegations` frame whenever background work starts or finishes, so the client can show what is running; each finished item carries its `status` and `summary`.
- The plugin holds fifty items per chat, dropping the oldest finished one past that, and drops summaries oldest-first from a frame over the size limit.
- The platform hint tells the agent to hand long independent work to a background delegation when a delegation tool is available.
- Sends a `tool_status` frame from the gateway's `pre_tool_call` and `post_tool_call` hooks for each tool call of a YUI turn or a run the gateway started on its own.
- The frame carries the hook's `tool_call_id` as `call_id` when there is one, and a `kind` of `web`, `terminal` or `files` for a web, terminal or file tool.
- A YUI turn is named by the chat's newest turn; a background run mints a `hermes-<n>` on its first tool call, and its `on_session_end` closes it with `turn_end`.
- A non-YUI cron job names no chat; with no session chat, the sole client is named only while it has an open turn. A frame with no client or no turn to name is dropped.
- The sweeper closes a run idle for 180 s, or in flight for 600 s.
- `generate_express` sends none, and neither does a tool call a delegated child makes.

## Home channel and cron

- Makes the first chat that connects the platform's home channel, which is where the gateway delivers cron results and cross-platform messages. A saved home stays, whichever chat connects later.
- It registers `YUI_HOME_CHANNEL` as its cron home-channel variable, so a cron job with `deliver: yui` reaches that chat wherever the job was made (Telegram, the CLI), and `deliver: all` includes her.
- For cron delivery the variable, when set, overrides the saved home channel.

## Reset

- Starts a new conversation on `reset` and ends the delegations still running for that chat.
- The gateway asks to confirm `/new`, and the plugin approves it because the client already did.

## Stop

- Stops the session's running agent on `stop`, which the client sends when the user presses stop.
- The frame carries the turn ids the client just stopped, and the plugin hands the gateway `/stop` only when at least one of them is still open on the chat and every open turn is named.
- A `stop` that arrives while a turn the frame does not name is open — one the gateway started on its own that the client has not seen a `render` of, or one that began after the client stopped — does nothing, and neither turn ends.
- A turn the gateway folded into the running one is not open on its own and ends with it.
- The acknowledgement `/stop` makes is never spoken, and each turn the cancellation closes ends with one `turn_end`.
- The gateway's `/stop` interrupts the running turn only: a delegation runs in the background apart from the turn that started it, so it keeps running and reports when it finishes.

## Exec approvals

- Raises a Hermes exec approval with a request id as an `ask` frame when the client's `accepts` lists `ask`.
- It carries Hermes's approval text, offered actions (`once`, `session`, `always`, `deny`, or fewer), and `expires_at` from `approvals.timeout`.
- For a client that does not accept `ask`, the approval times out.

## Asks

- An `answer` resolves only an offered choice, by `request_id`; an invalid choice leaves the Ask open.
- Settlement drops it and sends `ask_end` only when accepted.
- Open Asks wait while the client is away; unexpired ones replay after `ready` on a connection that accepts `ask`.
- Raises Hermes clarify questions as Asks with the question and choices; a multi-select question with buttons carries `multiple: true` without a hint sentence.
- Picked ids resolve as a JSON array string of full labels in the Ask's order, followed by any text.
- Without buttons, a multi-select question keeps Hermes's hint sentence.
- A text-only answer always follows Hermes's typed-reply rule; a single choice with text joins the label and text with a newline.
- A clarify without a timeout has no `expires_at`.
- Retiring an open clarify sends `ask_end` when the client accepts it.

## Turn schema

- Declares the `generate_express` schema when a turn opens, from the vocabulary that turn's chat published.
- The gateway holds one schema per process, and a turn reads it when its agent is built and again when it compacts its context, so a turn that reaches either point after another chat's turn opened runs with the other chat's ids and voice schema.
- A cue's `voice` is gated against the schema the chat's own vocabulary carries, whichever tool schema the model saw.
- Each switch between chats whose vocabularies differ rebuilds the gateway's cached agents.

## Client tools

- Registers the tools the client declares in its `hello.tools` frame and replaces them with each later `tools` frame, under the `yui` toolset: `rate_relation`, `set_mood` and `address_character` from every pet window, `show_artifact`, `yui_run`, `yui_look_screen`, `yui_read_file`, `yui_write_file`, `yui_edit_file`, `yui_search_files` and `yui_exec` from every Tauri pet window, and `body_action` from `main` alone.
- Client tools register at hello and at every turn start, and `generate_express` at plugin load and at every turn start with the chat's vocabulary; every registration happens again even when nothing changed.
- A Hermes plugin reload drops them: they come back one second later for every connected chat, an idle chat first, the home chat after the other idle chats, and a chat whose turn runs last.
- A name whose schema differs per chat is registered again at turn start with that chat's schema, because Hermes keeps one schema per tool name.
- A `tools` frame only replaces the tools stored for the chat; the next turn start or a plugin reload registers them, so a description that changed while connected reaches the model from then on. A name the new list omits stays registered until a plugin reload.
- So the model calls `body_action` to move the character, `yui_look_screen` to see her screen, and `yui_run` to reach her yui API: her state, Threads, letters, terminals, plugins, the waiting list, activity and the guides.

## Tool search

- Hermes defers `generate_express` behind its tool search: with `tools.tool_search.enabled` at its default `auto`, a tool that is neither a core Hermes tool nor in a direct-surface toolset leaves the model's tool list.
- The `tool_search`, `tool_describe` and `tool_call` bridge tools take its place, with a listing of names and descriptions.
- `generate_express` is in this plugin's `yui` toolset, so the model reaches it through that bridge.

## Tool calls to the client

- Each call sends one `tool_call` frame and blocks the handler's worker thread on the `tool_result`, counted from the send.
- The waits are: 20 s for `body_action` and `show_artifact`, 7 s for `rate_relation`, `set_mood` and `address_character`, 80 s for `yui_look_screen`, 75 s for `yui_read_file`, `yui_search_files`, `yui_write_file` and `yui_edit_file`, 135 s for `yui_exec`, and 125 s for `yui_run`.
- The client's own bound is 5 s lower for every tool but `yui_run`, which is 4 s lower.
- One call runs at a time per chat; a second waits for the first.
- A call answers `error: client disconnected` at once when no ready socket can take it, when the socket closes, or when a second hello replaces it, and `error: turn stopped` when the client stops the turn the call belongs to or resets the conversation.
- A wait that passes answers `error: no reply from the client within <n> s`.
- The `post_tool_call` hook sends `tool_status` `failed` instead of `done` when the call errored, Hermes refused it (status `blocked`), or a `body_action` result is not `ok`.

## Tool results with images

- Returns a client tool result with images as Hermes's `_multimodal` envelope: a text part followed by `image_url` parts carrying the data URLs inline, without file caching.
- A result without images is a string.
- A result with images needs an image-capable model and provider; Hermes substitutes a text summary when the model has no vision or the provider rejects list content.

## Backend commands

- States gateway-available built-ins as Backend commands in `ready.commands` only when the client accepts `command_reply`.
- The list excludes `new`, `stop`, `start`, `topic`, and commands whose output is an agent run.
- Descriptions and argument hints come from Hermes's registry.
- Runs a `command` as a gateway command with its id as `message_id`, control enabled, and no `client_context`.
- Matching gateway sends become one Markdown Command reply, joined with blank lines.
- Empty output sends empty text.
- Command replies open no Turn, carry no speech, and are cut with `…` to fit the frame cap.

## Command confirmations

- A background command failure adds a failure line.
- Hermes catches inline handler errors, so an inline failure replies with only the text collected before the error.
- Holds a command's reply while its slash confirmation is an Ask with `once`, `always`, and `cancel`.
- Its Answer runs the resolver and supplies the reply text.
- Only a reset's `/new` confirmation is auto-approved.
- Expiry or reset closes the confirmation Ask, clears the confirmation, and replies that the command was not run.
- Disconnect drops the command without a reply.
- Late sends for the last 32 dropped or finished command ids per chat are discarded.
