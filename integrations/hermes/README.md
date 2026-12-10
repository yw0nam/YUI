# Hermes Agent integration

[Hermes Agent](https://github.com/nousresearch/hermes-agent) is one optional backend for YUI. Its [YUI platform plugin](platform/yui/) serves the push transport: the app opens one WebSocket to the Hermes gateway at `http://127.0.0.1:8646` by default, and either side starts a turn on it. The app sends no persona card on push, so the agent supplies the persona.

## Setup

The shortest path is the app's **Connection** page: pick **Hermes Agent** and choose **Copy prompt**, then give the prompt to a Hermes agent on the same computer. The prompt names the [setup skill](platform/yui/skills/yui-platform-install/SKILL.md) at the app's version and the port. The skill installs the plugin, enables it, writes the platform config, and keeps the gateway's key, or creates one when the gateway has none.

The user restarts the gateway: send `/restart` in the same chat, or run `hermes -p <profile> gateway restart` in a terminal. Then they run `hermes config get --raw platforms.yui.extra.key` where Hermes runs (the page shows it) and paste the key into the page. YUI connects once the socket accepts.

To set it by hand instead, set `"chat_api": "push"` in `configs/endpoints.json`, or pick **Hermes Agent** in the settings panel's chat provider dropdown. `chat_base_url` is the plugin's WebSocket base: the client opens `<chat_base_url>/ws` and identifies itself with the key and a per-installation `chat_id`. The frames, the reconnect schedule and the size limits are in [docs/reference/push-transport.md](../../docs/reference/push-transport.md).

The chat model row is disabled in this mode, with its reason under it: the plugin picks the model. The settings panel's chat section carries a connection line instead, naming the conversation while the socket is up and stating that the backend refused the key when it closes with `4401`.

## What works on push

- **Turns.** A user turn goes to the chat's Hermes session, and the reply comes back over `/ws`. Either side starts a turn: a cron result or a delegation report arrives with no turn behind it.
- **Expression cues.** `generate_express` arrives inside the `speech` segments, each sentence carrying its own cues, and inside the closing `render` for text that did not stream ([what it does](platform/yui/docs/behaviour.md)).
- **Client tools.** The plugin registers the tools each window declares, under the `yui` toolset: `rate_relation`, `set_mood` and `address_character` from every pet window, `yui_run` from every Tauri pet window, and `body_action` and `yui_look_screen` from `main` alone. Each call sends one `tool_call` frame and waits on the client's `tool_result`.
- **Scheduled jobs.** A Hermes cron job with `deliver: yui` reaches the platform's home channel — by default the first YUI chat that connected — because the plugin registers `YUI_HOME_CHANNEL`. Reports that arrive while the client is away are held in memory, up to forty, and delivered as one summary turn when the client connects again.
- **Background work.** A `delegations` frame goes out whenever background work starts or finishes, from the agent's `delegate_task` tool, so the client shows a chip with what is running and each finished item's summary.
- **Ask cards.** Hermes's clarify questions and exec approvals leave as `ask` frames, and the client's `answer` resolves an offered choice. An invalid answer leaves the Ask open; an Ask that closes without the client's answer is retired with `ask_end` when the client accepts that frame.

## Profile setup

- Push install: the [setup skill](platform/yui/skills/yui-platform-install/SKILL.md) installs the plugin with `hermes plugins install`, pinned to the commit of the YUI release tag that matches the app, into the Hermes home of the chosen profile, enables it, writes the platform config, and asks the user to restart the gateway. The key is the gateway's: the skill keeps an existing one, creates one only when there is none, and never prints it.
- `platform_toolsets.yui` gives the platform every enabled MCP server until it names some, and naming servers there restricts it to them (`no_mcp` gives it none), as the plugin's [Enable](platform/yui/docs/install.md#enable) section describes. The list must include `skills` for the model to read any skill.
- Persona: [build an agent profile](../../skills/yui-profile-build/SKILL.md) from a character card, then follow [Place an agent profile on Hermes](persona/place.md) to put `SOUL.md`, the character's tastes skill and the shared YUI skills on a Hermes profile.
- Create a Hermes profile, add `docs/reference/client-context.md` to that profile's context, and instruct it to remember the contract.
- Two client presets that talk to two personas need one Hermes profile, one port, and one key per persona; each preset's chat server URL and key point at its own profile.
- The [daily briefing skill](../../skills/yui-daily-briefing/SKILL.md) reads `SKILL_DIR`, `YUI_BRIEFING_SPOOL`, and `YUI_BRIEFING_LINK` from the environment its shell commands run in. On Hermes, set them in the profile's `.env` and list the three names under `terminal.env_passthrough` in the profile's `config.yaml`.

## Responses mode (api-server)

Deprecated: the Responses route is removed from YUI in v0.9.0 ([#2499](https://github.com/yw0nam/YUI/issues/2499)). Push is the route for Hermes Agent.

Responses mode is the call-per-turn route: set `"chat_api": "responses"` and `chat_base_url` to the Hermes api-server, `http://localhost:8643` by default. The api-server key is its `API_SERVER_KEY` environment variable, sent as `Authorization: Bearer` from the chat key (a settings override, else `VITE_YUI_CHAT_KEY` in `.env.local`). A local Hermes runs unauthenticated by default, so an empty key is normal and sends no header.

The api-server forwards no client tools and no `generate_express` cues: its `/v1/chat/completions` emits a `hermes.tool.progress` telemetry event instead of `tool_calls`, and Responses carries no cues either, because the api-server does not pass a request's tools to its model. Push mode is the route that carries them.

The browser dev build sends Responses-mode chat through the dev server's same-origin mount, which forwards to the configured chat base URL and removes the `Origin` header. The api-server serves a request without `Origin` and rejects an `Origin` that is not in `API_SERVER_CORS_ORIGINS`, so the dev server needs no entry there.

## Pointers

- The platform plugin's layout and docs: [platform/yui/README.md](platform/yui/README.md)
- Protocol-level chat/STT/TTS wiring: [docs/agent-guide/backend-integration.md](../../docs/agent-guide/backend-integration.md)
