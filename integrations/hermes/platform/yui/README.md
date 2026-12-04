# YUI platform plugin for Hermes Agent

Connects a YUI client to a Hermes gateway over the push transport: one WebSocket that carries
turns in and finished replies out. The contract both sides speak is
[`docs/reference/push-transport.md`](../../../../docs/reference/push-transport.md).

## Layout

The plugin root is the package the gateway loads: `__init__.py` holds `register`, the platform
hint and the readiness probes, beside `plugin.yaml` and the uv project files.

| Path | Holds |
|---|---|
| `src/transport/` | `adapter.py`, the WebSocket server and the gateway hooks; `frames.py`, the frame size cap and the trimming that fits a frame under it; `playback.py`, the one-line notices a client's failed `playback` frame starts; `turn_images.py`, a turn's image data URLs decoded into gateway media-cache files |
| `src/commands/` | The built-in Backend command list, gateway dispatch, output collection, and confirmation lifetime |
| `src/turns/` | The per-chat turn state and the session lookup that finds its chat |
| `src/express/` | The client vocabulary and its voice-schema intake, the `generate_express` tool, the cue gate, and cue placement on sentences |
| `src/speech/` | The streamed answer, cut into the sentences `speech` frames carry |
| `src/activity/` | Reasoning, tool status, token usage, delegations, and the away-report queue |
| `src/tools/` | The client-declared tools: registration from `hello.tools` and later `tools` frames, declared again with the chat's own schema when its turn starts (Hermes keeps one schema per name), the blocking handler, the per-chat pending calls, and `image_result.py`, an image-bearing result as Hermes's `_multimodal` envelope |
| `skills/` | The install and smoke-test skills |
| `tests/` | The suite, run against stubbed gateway modules |

## Documentation

- [What it does](docs/behaviour.md): the frames, the streaming rules and the gateway behaviour
  this platform overrides.
- [Install](docs/install.md): copying the plugin in from the release tag, the config that enables
  it, and reaching it from outside the machine.
- [Development](docs/development.md): the test and lint commands, and the live smoke test.
- [Architecture map](docs/map.js): the plugin's modules, the calls and frames between them, and
  the flows of a turn. Open `docs/agent-guide/architecture/index.html?map=integrations/hermes/platform/yui/docs/map.js`
  from the repo root to view it.
