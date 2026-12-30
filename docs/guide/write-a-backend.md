---
description: "Write a backend for YUI: a walk through the WebSocket contract for agent authors."
---

# Write a backend

A backend is the agent that writes the words a character speaks. This page walks an agent author through the WebSocket contract. Each section summarises one part of the [WebSocket transport reference](../reference/websocket-transport.md) and links to that section. The reference is the contract.

Two shipped integrations are worked examples. Each one serves the WebSocket contract for one agent:

- The Hermes Agent platform plugin, in [`integrations/hermes/platform/yui/`](https://github.com/yw0nam/YUI/tree/main/integrations/hermes/platform/yui).
- The OpenClaw channel plugin, in [`integrations/openclaw/channel/`](https://github.com/yw0nam/YUI/tree/main/integrations/openclaw/channel).

## 1. When to speak the WebSocket transport

WebSocket is for a backend that can start a reply without a request. An agent that speaks first should use WebSocket ([Which protocol](connect-a-backend.md#which-protocol)). A backend that only answers requests can use Chat Completions instead.

- WebSocket keeps one socket open, so a reply arrives with no request. This includes a report on work the backend finished on its own ([Connection](../reference/websocket-transport.md#connection)).
- WebSocket is an optional extension for backends that can deliver without a request ([What each chat transport carries](../reference/websocket-transport.md#what-each-chat-transport-carries)).
- Backend commands are WebSocket only ([Backend commands](../reference/websocket-transport.md#backend-commands)).

## 2. The socket and the handshake

YUI opens `ws://` or `wss://` to the chat base URL, at the path `/ws`. Every frame is one JSON object with a `type` field. YUI sends `hello` first, and your `ready` answers it ([Connection](../reference/websocket-transport.md#connection)).

- `hello` carries the key, the `chat_id`, `accepts`, the `vocabulary` and the `tools` ([`hello`](../reference/websocket-transport.md#hello-client-%E2%86%92-backend)).
- You send a frame type to YUI only when `hello.accepts` lists it, beyond the base set ([What accepts covers](../reference/websocket-transport.md#what-accepts-covers)).
- `ready` may carry `max_turn_bytes` and `commands` ([`ready`](../reference/websocket-transport.md#ready-backend-%E2%86%92-client)).
- A wrong key closes the socket with code `4401`, and you send nothing ([`ready`](../reference/websocket-transport.md#ready-backend-%E2%86%92-client)).
- Text frames are capped at 256 KiB. A `turn` frame, and a `tool_result` with images, are capped at the `max_turn_bytes` that `ready` states, or at 256 KiB when it states none ([Frame sizes](../reference/websocket-transport.md#frame-sizes)).

## 3. The smallest turn

YUI sends a `turn` with a `turn_id`, a `client_context` and the user's `text`. Every frame you send for that turn carries the same `turn_id`, and a `turn_end` closes it ([Turns](../reference/websocket-transport.md#turns)).

A reply is one `render` with its segments, then one `turn_end`:

```json
{
  "type": "render",
  "turn_id": "1789365854947",
  "source": "hermes",
  "segments": [
    { "cues": [{ "emotion_id": "happy" }], "speech": "All green." },
    { "cues": [{ "emotion_id": "curious", "voice": { "tags": "soft, gentle", "scope": "whisper" }, "voice_spec_id": "3fa9c1" }], "speech": "Want the slow ones listed?" }
  ]
}
```

```json
{ "type": "turn_end", "turn_id": "1789365854947", "usage": { "input_tokens": 1200, "output_tokens": 80, "total_tokens": 1280 } }
```

- Each segment's cues render first, then its `speech` goes to TTS and the bubble ([Replies](../reference/websocket-transport.md#replies)).
- A turn with nothing to render sends only its `turn_end` ([Cues and silence](../reference/websocket-transport.md#cues-and-silence)).
- `turn_end` goes out once per turn, after the last `render` ([`turn_end`](../reference/websocket-transport.md#turn-end-backend-%E2%86%92-client)).
- `usage` is optional and covers the turn's last LLM call ([What usage carries](../reference/websocket-transport.md#what-usage-carries)).
- YUI waits 240 s from the `turn` frame. Each `render`, `speech`, `tool_status` or `error` frame of that turn restarts the wait. A `reasoning` or `tool_call` frame does not restart it. When the wait passes, the turn ends ([The frame wait](../reference/websocket-transport.md#the-frame-wait)).

## 4. Streamed speech, Express cues and `[SILENT]`

A `speech` frame carries one finished sentence while the reply is still being written. The next `render` of the turn plays its segments and closes that utterance ([Replies](../reference/websocket-transport.md#replies)).

- You may join lines, repeat a sentence, or send no `speech` frames at all. The whole reply can then arrive in the `render` ([What a slice may do](../reference/websocket-transport.md#what-a-slice-may-do)).
- An Express cue is `emotion_id`, `strength`, `motion_id`, `voice` and `voice_spec_id`, all optional. Its shape is the `generate_express` argument ([Cues and silence](../reference/websocket-transport.md#cues-and-silence); [Client context](../reference/client-context.md)).
- YUI sends its current vocabulary in `hello`, and again in a `vocabulary` frame when it changes ([`vocabulary`](../reference/websocket-transport.md#vocabulary-client-%E2%86%92-backend)).
- A `voice` without a string `voice_spec_id` is ignored at the merge ([Cues and silence](../reference/websocket-transport.md#cues-and-silence)).
- Silence is a `render` whose speech is empty or the bare `[SILENT]` token. Cues on a silent render still play ([Cues and silence](../reference/websocket-transport.md#cues-and-silence)).

Keep three speaking invariants. Treat `client_context` as the bare `<observation>` block with no header line. Continue from a `reacted:` line, which reports what the body already showed. Send the bare `[SILENT]` token when the turn stays quiet, as the entire reply ([Client context](../reference/client-context.md)).

Whether a character speaks is the backend's judgment. Once a character has the turn, no client-side gate decides whether she speaks. YUI renders whatever text arrives ([Speech and silence](../reference/client-context.md#speech-and-silence)).

## 5. Stop, errors and reconnect

A `stop` frame names the turn ids the user just stopped. You stop those still running, send each its `turn_end`, and ignore an id you do not hold ([`stop`](../reference/websocket-transport.md#stop-client-%E2%86%92-backend)). A backend that ignores `stop` stays correct, because YUI drops the frames of the stopped turns itself.

- Send an `error` frame only to a client whose `accepts` lists `error`. It comes before that turn's `turn_end` ([`error`](../reference/websocket-transport.md#error-backend-%E2%86%92-client)).
- Without `error` in `accepts`, send your failure line in a `render` ([What accepts covers](../reference/websocket-transport.md#what-accepts-covers)).
- A `reset` starts a fresh conversation under the same `chat_id`. Long-term memory stays, and every open Ask ends with `ask_end` ([`reset`](../reference/websocket-transport.md#reset-client-%E2%86%92-backend)).
- YUI reconnects after every close except `4401`, on a delay that starts at 1 s, doubles, and caps at 30 s ([Reconnect](../reference/websocket-transport.md#reconnect)).
- A `4401` close schedules no retry ([Reconnect](../reference/websocket-transport.md#reconnect)).

## 6. Client tools

YUI declares its tools in `hello.tools`, and sends a `tools` frame when the list changes ([`tools`](../reference/websocket-transport.md#tools-client-%E2%86%92-backend)). The tool list depends on the window, so check [Which window declares which tools](../reference/client-tools.md#which-window-declares-which-tools).

- A `tool_call` carries an `id`, a `turn_id`, a `name` and `arguments`. Answer it with a `tool_result` that echoes the `id` and the `turn_id` ([`tool_call`](../reference/websocket-transport.md#replies)).
- YUI runs calls one at a time per chat, in arrival order ([The client's rules](../reference/websocket-transport.md#the-client-s-rules)).
- Your handler waits for the `tool_result` for the time in the backend adapter column of [Tool call waits](../reference/websocket-transport.md#tool-call-waits).
- On a `stop`, a socket close or a socket replacement, answer each waiting call at once with `error: client disconnected` or `error: turn stopped` ([The backend adapter's rules](../reference/websocket-transport.md#the-backend-adapter-s-rules)).
- `generate_express` is not declared on WebSocket. Its cues arrive in `render` and `speech` segments ([Declaration per transport](../reference/client-tools.md#declaration-per-transport)).

## 7. What only WebSocket carries

These features exist only on WebSocket. Chat Completions has no frame for them.

| Feature | Frames | Reference |
|---|---|---|
| A turn the backend starts with no request | A `render` under a `turn_id` the backend mints | [Turn ids](../reference/websocket-transport.md#turn-ids) |
| Work handed to background workers | `delegations`, the full list each time | [Replies](../reference/websocket-transport.md#replies) |
| Asks | `ask`, answered by an `answer`, closed by `ask_end` | [Asks](../reference/websocket-transport.md#asks) |
| Backend commands | `ready.commands`, `command`, `command_reply` | [Backend commands](../reference/websocket-transport.md#backend-commands) |

Tool progress reaches the status label on every transport. On WebSocket it arrives as `tool_status` frames ([What the backend sends back](../reference/websocket-transport.md#what-the-backend-sends-back)).

A `tool_status` carries an optional `call_id`, unique within the turn, so an overlapping call of the same tool pairs its `done` with its `running`. Its optional `kind` (`"web"`, `"terminal"` or `"files"`) names the tool panel the call raises; a call with no kind shows as the terminal panel.

- During a hold (Rest, Focus, Quiet, Step aside, presentation mode, or the screen lock), YUI drops `render`, `speech`, `reasoning` and `error` frames for a turn it did not open, except a marked reminder. `tool_status` is suppressed only when the turn is cut or she is suspended. See [Unsolicited turns during a hold](../reference/websocket-transport.md#unsolicited-turns-during-a-hold).
- The WebSocket wire carries no hold frame. A backend that wants zero-cost deferral posts to `POST /signals`.

## 8. A local test

This test points one character at your backend. It needs your backend running with its WebSocket open.

1. Start the backend. For a shipped integration, follow [the Hermes Agent README](https://github.com/yw0nam/YUI/blob/main/integrations/hermes/README.md) or [the OpenClaw README](https://github.com/yw0nam/YUI/blob/main/integrations/openclaw/README.md).
2. In YUI, right-click the character, choose **More**, then **Settings**, open **Connection**, then **Advanced**, and find **Set up manually** ([Connect a backend](connect-a-backend.md#setup)).
3. Set **Connection type** to WebSocket. OpenClaw and Hermes Agent fill it for you. In **Address**, enter the backend's base URL, for example `http://127.0.0.1:8646`. YUI derives the `ws://` or `wss://` address and the `/ws` path from it ([Connection](../reference/websocket-transport.md#connection), [Which protocol](connect-a-backend.md#which-protocol)).
4. Enter the key your backend issues in **Key**. It travels in `hello` ([`hello`](../reference/websocket-transport.md#hello-client-%E2%86%92-backend)).
5. Close the window and press `/`. Type one message and send it.
6. Check the app log for `ws_ready` and `websocket.turn_end` ([Connection records](../reference/websocket-transport.md#connection-records)). The `websocket.render` line is a turn record, written apart from the app log, and it carries the same `turn_id` ([Turn records](../reference/websocket-transport.md#turn-records)).

The character answers with the reply your backend sent. A failed turn logs `websocket.error` with its message, and its `websocket.turn_end` still follows ([Turn end, error and stop](../reference/websocket-transport.md#turn-end-error-and-stop)).
