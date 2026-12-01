# Hermes Agent adapter

[Hermes Agent](https://github.com/nousresearch/hermes-agent) is one optional backend for YUI. Its chat endpoint is the Hermes api-server, at `http://localhost:8643` by default.

## Requirements

**Responses mode or push mode.** Responses mode is the call-per-turn route described below; push mode is the persistent WebSocket described under [Push mode](#push-mode). For responses mode set `"chat_api": "responses"` in `configs/endpoints.json`. The Hermes api-server's `/v1/chat/completions` does not surface tool calls; it emits a custom `hermes.tool.progress` telemetry event (name + status, no arguments) instead of `tool_calls`, so `generate_express` cues never arrive in Chat Completions mode.

**Auth.** The api-server key is its `API_SERVER_KEY` environment variable. YUI sends it as `Authorization: Bearer` from the chat key (settings override, else `VITE_YUI_CHAT_KEY` in `.env.local`). A local Hermes runs unauthenticated by default, so an empty key is normal and sends no header.

**Dev proxy (web dev only, not Tauri).** The browser dev build sends Responses-mode chat through the dev server's same-origin mount, which forwards to the configured chat base URL and removes the `Origin` header. The Hermes api-server serves a request without `Origin` and rejects an `Origin` that is not in `API_SERVER_CORS_ORIGINS`, so the dev server needs no entry there.

## Setup

The shortest path is the app's **Connection** page: pick **Hermes Agent** and choose **Copy prompt**, then give the prompt to a Hermes agent on the same computer. The prompt names the [setup skill](platform/yui/skills/yui-platform-install/SKILL.md) at the app's version and the port. The skill installs the plugin, enables it, writes the platform config, and keeps the gateway's key, or creates one when the gateway has none.

The user restarts the gateway: send `/restart` in the same chat, or run `hermes -p <profile> gateway restart` in a terminal. Then they run `hermes config get --raw platforms.yui.extra.key` where Hermes runs (the page shows it) and paste the key into the page. YUI connects once the socket accepts.

## Push mode

Set `"chat_api": "push"` in `configs/endpoints.json`, or pick **Hermes Agent** in the settings panel's chat provider dropdown. The Hermes side of this mode is the platform plugin under `integrations/hermes/platform/yui/`, and `chat_base_url` is that plugin's WebSocket base: the client opens `<chat_base_url>/ws` and identifies itself with the key and a per-installation `chat_id`. The frames, the reconnect schedule and the size limits are in [docs/reference/push-transport.md](../../docs/reference/push-transport.md).

The chat model row is disabled in this mode, with its reason under it: the plugin picks the model. The settings panel's chat section carries a connection line instead, naming the conversation while the socket is up and stating that the backend refused the key when it closes with `4401`.

## Profile setup

- Push mode install: the [setup skill](platform/yui/skills/yui-platform-install/SKILL.md) installs the plugin with `hermes plugins install`, pinned to the commit of the YUI release tag that matches the app, into the Hermes home of the chosen profile, enables it, writes the platform config, and asks the user to restart the gateway. The key is the gateway's: the skill keeps an existing one, creates one only when there is none, and never prints it.
- Responses mode: expression cues arrive on push only; Chat Completions and Responses carry none, because the Hermes API server does not pass a request's tools to its model.
- Push mode: the platform plugin takes the vocabulary from the client and carries `generate_express` itself. `platform_toolsets.yui` gives the platform every enabled MCP server until it names some, and naming servers there restricts it to them (`no_mcp` gives it none), as the plugin's [Enable](platform/yui/docs/install.md#enable) section describes. The list must include `skills` for the model to read any skill.
- Create a Hermes profile, add `docs/reference/client-context.md` to that profile's context, and instruct it to remember the contract.
- Two client presets that talk to two personas need one Hermes profile, one port, and one key per persona; each preset's chat server URL and key point at its own profile.
- The [daily briefing skill](../../skills/yui-daily-briefing/SKILL.md) reads `SKILL_DIR`, `YUI_BRIEFING_SPOOL`, and `YUI_BRIEFING_LINK` from the environment its shell commands run in. On Hermes, set them in the profile's `.env` and list the three names under `terminal.env_passthrough` in the profile's `config.yaml`.

## Pointers

- Protocol-level chat/STT/TTS wiring: [docs/agent-guide/backend-integration.md](../../docs/agent-guide/backend-integration.md)
- Hermes-side desire system: [desire/README.md](desire/README.md)
