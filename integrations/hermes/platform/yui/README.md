# YUI platform plugin for Hermes Agent

Connects a YUI client to a Hermes gateway over the WebSocket transport: one WebSocket that carries
turns in and finished replies out. The contract both sides speak is
[`docs/reference/websocket-transport.md`](../../../../docs/reference/websocket-transport.md).

## Layout

The plugin root is the package the gateway loads: `__init__.py` holds `register`, the platform
hint and the readiness probes, beside `plugin.yaml` and the uv project files.

| Path | Holds |
|---|---|
| `src/transport/` | `adapter.py`, the WebSocket server and the gateway hooks; `frames.py`, the frame size cap and the trimming that fits a frame under it; `playback.py`, the one-line notices a client's failed `playback` frame starts; `turn_images.py`, a turn's image data URLs decoded into gateway media-cache files |
| `src/setup/` | `setup.py`, `hermes yui setup`, `hermes yui key` and the `hermes gateway setup` entry: the platform's config and its key; `skills.py`, registering every skill under `skills/` except the `yui-platform-*` ones |
| `src/commands/` | The built-in Backend command list, gateway dispatch, output collection, and confirmation lifetime |
| `src/turns/` | The per-chat turn state and the session lookup that finds its chat |
| `src/express/` | The client vocabulary and its voice-schema intake, the `generate_express` tool, the cue gate, and cue placement on sentences |
| `src/speech/` | The streamed answer, cut into the sentences `speech` frames carry |
| `src/activity/` | Reasoning, tool status, token usage, delegations, and the away-report queue |
| `src/tools/` | The client-declared tools: registration from `hello.tools` and later `tools` frames, declared again with the chat's own schema when its turn starts (Hermes keeps one schema per name), the blocking handler, the per-chat pending calls, and `image_result.py`, an image-bearing result as Hermes's `_multimodal` envelope |
| `skills/` | The install and smoke-test skills |
| `tests/` | The suite, run against stubbed gateway modules |

## What it does on your machine

- It opens one WebSocket listener inside the gateway process, on `127.0.0.1:8646` unless
  `platforms.yui.extra.host` and `port` say otherwise. It starts no separate process.
- The platform refuses to start without a key. The key comes from `platforms.yui.extra.key`, or from
  `YUI_PLATFORM_KEY` through Hermes's secret route. A client must present it in its `hello` frame.
- An upgrade from a web page outside the YUI app and loopback origins is refused with HTTP 403
  ([WebSocket transport § Origin](../../../../docs/reference/websocket-transport.md#origin)).
- It makes no outbound network request and runs no shell command. A tool the client declares runs
  in the YUI client; the plugin only forwards the call over the socket and returns the result.
- It registers `generate_express`, forwards any tools the connected client declares under the `yui`
  toolset, and hooks on the agent's answer stream, tool calls, delegations and token usage. What
  they see goes to the connected YUI client as frames.
- It registers the skills in its `skills/` folder, except the `yui-platform-*` ones. The agent lists
  them as `yui:<name>`.
- It keeps no file of its own. On a client's first connection, when the platform has no home
  channel, it records that chat as the home channel in the profile's `config.yaml`, through
  Hermes's `persist_home_channel`. A turn's image attachments are handed to Hermes's image cache,
  which stores them in the active profile's `cache/images` folder under the Hermes home. It also
  checks whether a path named in reply text is an existing file, to keep that path out of the
  speech.
- It writes the profile's `config.yaml` and env file only when the user runs `hermes yui setup` or the
  YUI entry of `hermes gateway setup` ([Install](docs/install.md#enable)).
- It sends no telemetry.

## Documentation

- [What it does](docs/behaviour.md): the frames, the streaming rules and the gateway behaviour
  this platform overrides.
- [Install](docs/install.md): copying the plugin in from the release tag, `hermes yui setup`, the path
  without an agent, and reaching it from outside the machine.
- [Development](docs/development.md): the test and lint commands, and the live smoke test.
- [Architecture map](docs/map.js): the plugin's modules, the calls and frames between them, and
  the flows of a turn. Open `docs/agent-guide/architecture/index.html?map=integrations/hermes/platform/yui/docs/map.js`
  from the repo root to view it.
