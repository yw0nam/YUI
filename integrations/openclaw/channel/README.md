# openclaw-yui

An OpenClaw channel plugin that serves YUI's WebSocket transport. A YUI client connects to it over a
local WebSocket, sends its turns, and gets the agent's replies back as WebSocket frames, including
replies the agent sends on its own. The contract both sides speak is
[`docs/reference/websocket-transport.md`](https://github.com/yw0nam/YUI/blob/main/docs/reference/websocket-transport.md).

## Install

```bash
openclaw plugins install npm:openclaw-yui@<YUI app version> --accept-capabilities
```

The OpenClaw channel plugin's version equals the YUI app version it ships with.

## Config

The channel reads `channels.yui`:

| Key | Default | Meaning |
|---|---|---|
| `port` | `18647` | The port the socket listens on. The client connects to `ws://<host>:<port>/ws` |
| `host` | `127.0.0.1` | The address the socket binds |
| `key` | none | The key a client's `hello` must carry. Optional on a loopback host, required on any other. A web page outside the YUI app and loopback origins is refused either way ([WebSocket transport § Origin](../../../docs/reference/websocket-transport.md#origin)) |

The account counts as configured once `channels.yui` is set.

## Sessions and turn ids

Each YUI chat has its own OpenClaw session, `agent:<agent id>:yui:<account>:direct:<chat_id>`.
Delivery to the target `yui:<chat_id>` reaches that chat's socket.

A reply the agent starts on its own, such as a cron announcement or a sub-agent result, goes out
under a turn id the OpenClaw channel plugin mints, `openclaw-<gateway start ms>-<n>`, with `<n>` counted
from 1 each time the gateway starts, so an id never repeats across restarts.

## Questions

An agent's `ask_user` call on a YUI chat becomes an Ask. However the question reaches the channel —
as an outbound payload to `sendPayload` or as the turn's own tool-kind delivery — the plugin reads the
question record over a loopback gateway client, sends one `ask` frame, resolves the record with the
first valid `answer` frame, and sends `ask_end` when the question ends without this client's answer.
Open, unexpired Asks are sent again after `ready` on the chat's next connection, and a chat reset
cancels its open questions. `ask_user` reaches the model only when the agent's tool policy offers it:
OpenClaw's `coding` and `messaging` tool profiles include it, `minimal` does not, and `tools.alsoAllow`
adds it.

An Ask reaches only a chat whose `hello` `accepts` lists `ask`. The question goes out as text instead
when the chat does not accept `ask`, when a question is secret, when the record cannot be read or
shown, or when the frame cannot go out whole.

## Approvals

An OpenClaw exec or plugin approval aimed at a YUI chat opens as one Ask in that chat. It carries the
approval id as `ask_id`, its expiry as `expires_at`, and one question with one choice per decision
the SDK view offers, in the order `Allow Once` (`primary`), `Always Allow`, `Deny` (`danger`). An
`answer` naming an offered decision resolves the approval through the Gateway's approval service with
the chat as reviewer. A decision another surface won sends `ask_end`; so does expiry. A reset drops
the chat's open approval Asks locally and does not decide the Gateway approval. A chat whose `hello`
does not accept `ask` keeps core's text fallback.

## Layout

| Path | Holds |
|---|---|
| `src/index.ts` | The OpenClaw channel plugin entry |
| `src/channel/` | The channel plugin object, account config, the `yui:<chat_id>` target, and the approval capability |
| `src/gateway/` | The account's lifecycle, and the outbound sends that reach a running account |
| `src/asks/` | Each chat's open Asks: a question record or an approval as one `ask` frame, its answers, ends, reset and replay, and the loopback question client |
| `src/transport/` | The socket server and handshake, each chat's client and held frames, the frame size cap |
| `src/turns/` | Each chat's turns: dispatch into OpenClaw, completion, `stop` and `reset` |
| `src/replies/` | Reply text as `speech` and `render` frames, and the sentence cutting |
| `src/tools/` | The client tools of a YUI chat's run, and each forwarded call as a `tool_call` answered by `tool_result` |
| `src/express/` | `generate_express` from the chat's vocabulary and voice schema, the cue gate, and cues placed on the reply's sentences |
| `src/activity/` | The hooks that send `delegations` for a chat's sub-agents and `tool_status` for its running turn |

## Development

The package needs the Node major in [`.nvmrc`](.nvmrc). From the repository root, `scripts/pkg-run.sh` runs a
command under that Node and installs `node_modules` first when they are missing:

```bash
bash scripts/pkg-run.sh integrations/openclaw/channel npm run typecheck
bash scripts/pkg-run.sh integrations/openclaw/channel npm test
bash scripts/pkg-run.sh integrations/openclaw/channel npm run lint
```

The tests drive the OpenClaw channel plugin's socket with a real WebSocket client against a hand-written fake of
the OpenClaw runtime and of its question gateway, and check every frame against the WebSocket frame fixtures in
[`src/contract/websocket-frames.json`](https://github.com/yw0nam/YUI/blob/main/src/contract/websocket-frames.json).
