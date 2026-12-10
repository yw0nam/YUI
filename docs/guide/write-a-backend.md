# Write a backend

A backend is the agent that writes the words a character speaks. This page walks an agent author through the push contract. Each section summarises one part of the [push transport reference](../reference/push-transport.md) and links the section it summarises. The reference is the contract, and this page only summarises it.

Two shipped integrations are worked examples. Each one serves the push contract for one agent:

- The Hermes Agent platform plugin, in [`integrations/hermes/platform/yui/`](https://github.com/yw0nam/YUI/tree/main/integrations/hermes/platform/yui).
- The OpenClaw channel plugin, in [`integrations/openclaw/channel/`](https://github.com/yw0nam/YUI/tree/main/integrations/openclaw/channel).

## 1. When to speak push

Push is for a backend that can start a reply without a request. An agent that speaks first should use push ([Which protocol](connect-a-backend.md#which-protocol)). A server that only answers requests can use the request transports instead.

- Push keeps one socket open, so a reply arrives with no request. This includes a report on work the backend finished on its own ([Connection](../reference/push-transport.md#connection)).
- Push is an optional extension for backends that can deliver without a request ([What each chat transport carries](../reference/push-transport.md#what-each-chat-transport-carries)).
- Backend commands are push only ([Backend commands](../reference/push-transport.md#backend-commands)).

## 2. The socket and the handshake

YUI opens `ws://` or `wss://` to the chat base URL, at the path `/ws`. Every frame is one JSON object with a `type` field. YUI sends `hello` first, and your `ready` answers it ([Connection](../reference/push-transport.md#connection)).

- `hello` carries the key, the `chat_id`, `accepts`, the `vocabulary` and the `tools` ([`hello`](../reference/push-transport.md#connection)).
- You send a frame type to YUI only when `hello.accepts` lists it, beyond the base set ([What accepts covers](../reference/push-transport.md#what-accepts-covers)).
- `ready` may carry `max_turn_bytes` and `commands` ([`ready`](../reference/push-transport.md#connection)).
- A wrong key closes the socket with code `4401`, and you send nothing ([`ready`](../reference/push-transport.md#connection)).
- Text frames are capped at 256 KiB. A `turn` frame is capped at the `max_turn_bytes` that `ready` states, when it states one ([Frame sizes](../reference/push-transport.md#frame-sizes)).

## 3. The smallest turn

YUI sends a `turn` with a `turn_id`, a `client_context` and the user's `text`. Every frame you send for that turn carries the same `turn_id`, and a `turn_end` closes it ([Turns](../reference/push-transport.md#turns)).

A reply is one `render` with its segments, then one `turn_end`:

```json
{
  "type": "render",
  "turn_id": "1789365854947",
  "source": "hermes",
  "segments": [
    { "cues": [{ "emotion_id": "happy" }], "speech": "All green." },
    { "cues": [{ "emotion_id": "curious", "voice": { "tags": ["👂"] }, "voice_spec_id": "3fa9c1" }], "speech": "Want the slow ones listed?" }
  ]
}
```

```json
{ "type": "turn_end", "turn_id": "1789365854947", "usage": { "input_tokens": 1200, "output_tokens": 80, "total_tokens": 1280 } }
```

- Each segment's cues render first, then its `speech` goes to TTS and the bubble ([Replies](../reference/push-transport.md#replies)).
- A turn with nothing to render sends only its `turn_end` ([Cues and silence](../reference/push-transport.md#cues-and-silence)).
- `turn_end` goes out once per turn, after the last `render` ([`turn_end`](../reference/push-transport.md#replies)).
- `usage` is optional and covers the turn's last LLM call ([What usage carries](../reference/push-transport.md#what-usage-carries)).
- YUI waits 240 s per turn for the next frame ([The frame wait](../reference/push-transport.md#the-frame-wait)).

## 4. Streamed speech, Express cues and `[SILENT]`

A `speech` frame carries one finished sentence while the reply is still being written. The next `render` of the turn plays its segments and closes that utterance ([Replies](../reference/push-transport.md#replies)).

- You may join lines, repeat a sentence, or send no `speech` frames at all. The whole reply can then arrive in the `render` ([What a slice may do](../reference/push-transport.md#what-a-slice-may-do)).
- An Express cue is `emotion_id`, `motion_id`, `voice` and `voice_spec_id`, all optional. Its shape is the `generate_express` argument ([Cues and silence](../reference/push-transport.md#cues-and-silence); [Client context](../reference/client-context.md)).
- YUI sends its current vocabulary in `hello`, and again in a `vocabulary` frame when it changes ([`vocabulary`](../reference/push-transport.md#connection)).
- A `voice` without a string `voice_spec_id` is ignored at the merge ([Cues and silence](../reference/push-transport.md#cues-and-silence)).
- Silence is a `render` whose speech is empty or the bare `[SILENT]` token. Cues on a silent render still play ([Cues and silence](../reference/push-transport.md#cues-and-silence)).

Whether a character speaks is the backend's judgment. YUI renders whatever text arrives ([AGENTS.md](https://github.com/yw0nam/YUI/blob/main/AGENTS.md)).

## 5. Stop, errors and reconnect

A `stop` frame names the turn ids the user just stopped. You stop those still running, send each its `turn_end`, and ignore an id you do not hold ([`stop`](../reference/push-transport.md#stop-client-%E2%86%92-backend)).

- Send an `error` frame only to a client whose `accepts` lists `error`. It comes before that turn's `turn_end` ([`error`](../reference/push-transport.md#replies)).
- Without `error` in `accepts`, YUI renders your failure line instead ([What accepts covers](../reference/push-transport.md#what-accepts-covers)).
- A `reset` starts a fresh conversation under the same `chat_id`. Long-term memory stays, and every open Ask ends with `ask_end` ([`reset`](../reference/push-transport.md#reset-client-%E2%86%92-backend)).
- YUI reconnects after every close except `4401`, on a delay that starts at 1 s, doubles, and caps at 30 s ([Reconnect](../reference/push-transport.md#reconnect)).
- A `4401` close schedules no retry ([Reconnect](../reference/push-transport.md#reconnect)).

## 6. Client tools

YUI declares its tools in `hello.tools`, and sends a `tools` frame when the list changes ([`tools`](../reference/push-transport.md#tools-client-%E2%86%92-backend)). The tool list depends on the window, so check [Which window declares which tools](../reference/client-tools.md#which-window-declares-which-tools).

- A `tool_call` carries an `id`, a `turn_id`, a `name` and `arguments`. Answer it with a `tool_result` that echoes the `id` and the `turn_id` ([`tool_call`](../reference/push-transport.md#replies)).
- YUI runs calls one at a time per chat, in arrival order ([The client's rules](../reference/push-transport.md#the-client-s-rules)).
- Your handler waits for the `tool_result` for the time in [Tool call waits](../reference/push-transport.md#tool-call-waits).
- On a `stop`, a socket close or a socket replacement, answer each waiting call at once with `error: client disconnected` or `error: turn stopped` ([The backend adapter's rules](../reference/push-transport.md#the-backend-adapter-s-rules)).
- `generate_express` is not declared on push. Its cues arrive in `render` and `speech` segments ([Declaration per transport](../reference/client-tools.md#declaration-per-transport)).

## 7. What only push carries

These features exist only on push. The request transports have no frame for them.

| Feature | Frames | Reference |
|---|---|---|
| A turn the backend starts with no request | A `render` under a `turn_id` the backend mints | [Turn ids](../reference/push-transport.md#turn-ids) |
| Work handed to background workers | `delegations`, the full list each time | [Replies](../reference/push-transport.md#replies) |
| Questions for the user | `ask`, answered by an `answer`, closed by `ask_end` | [Asks](../reference/push-transport.md#asks) |
| Slash commands | `ready.commands`, `command`, `command_reply` | [Backend commands](../reference/push-transport.md#backend-commands) |
| Tool progress in the status label | `tool_status` | [Replies](../reference/push-transport.md#replies) |

- During a hold (Rest, Focus, or Quiet), YUI drops speech and status for a turn it did not open. The push wire carries no hold frame. A backend that wants zero-cost deferral posts to `POST /signals` ([Unsolicited turns during a hold](../reference/push-transport.md#unsolicited-turns-during-a-hold)).

## 8. A local test

This test points one character at your backend. It needs your backend running with its push socket open.

1. Start the backend. For a shipped integration, follow [the Hermes Agent README](https://github.com/yw0nam/YUI/blob/main/integrations/hermes/README.md) or [the OpenClaw README](https://github.com/yw0nam/YUI/blob/main/integrations/openclaw/README.md).
2. In YUI, right-click the character, choose **Settings**, open **Connection**, and choose **Set it by hand** ([Connect a backend](connect-a-backend.md#setup)).
3. Set **Type** to Push. OpenClaw and Hermes Agent fill it for you. Enter the socket address in **Chat server URL** ([Which protocol](connect-a-backend.md#which-protocol)).
4. Enter the key your backend issues in **Chat API key**. It travels in `hello` ([`hello`](../reference/push-transport.md#connection)).
5. Close the window and press `/`. Type one message and send it.
6. Check the app log. Expect `ws_ready`, then `push.render` and `push.turn_end` with the same `turn_id` ([Logging](../reference/push-transport.md#logging)).

The turn should play one spoken line. A failed turn logs `push.error` with its message instead ([Logging](../reference/push-transport.md#logging)).
