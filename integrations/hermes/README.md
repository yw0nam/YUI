# Hermes Agent integration

[Hermes Agent](https://github.com/nousresearch/hermes-agent) is one optional backend for YUI. Its [YUI platform plugin](platform/yui/) serves the WebSocket transport: the app opens one WebSocket to the Hermes gateway at `http://127.0.0.1:8646` by default, and either side starts a turn on it. The app sends no persona card on WebSocket, so the agent supplies the persona.

## Setup

The shortest path is the app's **Connection** tab: pick **Hermes Agent** and choose **Copy prompt**, then give the prompt to a Hermes agent on the same computer. The prompt names the [setup skill](platform/yui/skills/yui-platform-install/SKILL.md) at the app's version and the port. The skill installs the plugin, enables it, writes the platform config with `hermes yui setup`, and keeps the gateway's key, or creates one when the gateway has none.

Restart the gateway: send `/restart` in the same chat, or run `hermes -p <profile> gateway restart` in a terminal. Then run `hermes yui key` where Hermes runs (the tab shows it) and paste the key into the tab. YUI connects once the gateway accepts the connection.

To set it by hand instead, set `"chat_api": "websocket"` in `configs/endpoints.json`, or open **Settings › Connection › Advanced › Set up manually** and pick **Hermes Agent** as the **Provider**.

`chat_base_url` is the plugin's WebSocket base: the client opens `<chat_base_url>/ws` and identifies itself with the key and a per-installation `chat_id`. The frames, the reconnect schedule and the size limits are in [docs/reference/websocket-transport.md](../../docs/reference/websocket-transport.md).

The agent picks the model in this mode, so **Model and thinking depth** reads **The agent decides**. The line under the connection says whether the gateway answers. When the socket closes with `4401`, it says the gateway refused the key.

## What works on WebSocket

- **Turns.** A user turn goes to the chat's Hermes session, and the reply comes back over `/ws`. Either side starts a turn: a cron result or a delegation report arrives with no turn behind it.
- **Express cues.** `generate_express` arrives inside the `speech` segments, each sentence carrying its own cues, and inside the closing `render` for text that did not stream ([what it does](platform/yui/docs/behaviour.md)).
- **Client tools.** The plugin registers the tools each window declares, under the `yui` toolset: `rate_relation`, `set_mood` and `address_character` from every pet window, `show_artifact`, `yui_run`, the file tools (`yui_read_file`, `yui_write_file`, `yui_edit_file`, `yui_search_files`) and `yui_exec` from every Tauri pet window, and `body_action` and `yui_look_screen` from `main` alone. Each call sends one `tool_call` frame and waits on the client's `tool_result`.
- **Scheduled jobs.** A Hermes cron job with `deliver: yui` reaches the platform's home channel — by default the first YUI chat that connected — because the plugin registers `YUI_HOME_CHANNEL`. Reports that arrive while the client is away are held in memory, up to forty, and delivered as one turn when the client connects again. A job for a reminder the user asked for sets `wrap_response: "off"` and starts its output with `[TIME_SENSITIVE]` ([what the mark does](../../docs/reference/websocket-transport.md#reminders-the-user-asked-for)): with the default header, `Cronjob Response: <name>` comes first and the client does not see the mark.
- **Client tools in a scheduled job.** A job reaches the tools above, such as `yui_run` for a [letter](../../skills/yui-own-time/SKILL.md), when its `enabled_toolsets` holds `yui` beside the toolsets it needs and exactly one client is connected to the profile. With the client closed the call answers `error: client disconnected`. A job whose reply she speaks sets `wrap_response: "off"`. Only a run started by the gateway's own ticker reaches the client; `hermes cron run` does not.
- **Background work.** A `delegations` frame goes out whenever background work starts or finishes, from the agent's `delegate_task` tool, so the client shows a chip with what is running and each finished item's summary.
- **Ask cards.** Hermes's clarify questions and exec approvals leave as `ask` frames, and the client's `answer` resolves an offered choice. An invalid answer leaves the Ask open; an Ask that closes without the client's answer is retired with `ask_end` when the client accepts that frame.

## Profile setup

- WebSocket install: the [setup skill](platform/yui/skills/yui-platform-install/SKILL.md) installs the plugin and the shared YUI skills from [`yw0nam/yui-hermes`](https://github.com/yw0nam/yui-hermes) with `hermes plugins install`, pinned to the commit of the release tag that matches the app, into the Hermes home of the chosen profile, enables it, writes the platform config, and asks the user to restart the gateway. The key is the gateway's: the skill keeps an existing one, creates one only when there is none, and never prints it.
- While `platform_toolsets.yui` names no MCP server, the platform gets every enabled one. Naming servers there limits the platform to those (`no_mcp` gives it none), as the plugin's [Enable](platform/yui/docs/install.md#enable) section describes. The list must include `skills` for the model to read any skill.
- Persona: [build an agent profile](../../skills/yui-profile-build/SKILL.md) from a character card, then follow [Place an agent profile on Hermes](persona/place.md) to put `SOUL.md` and the character's tastes skill on a Hermes profile.
- Two client presets that talk to two personas need one Hermes profile, one port, and one key per persona; each preset's chat server URL and key point at its own profile.
- The [daily briefing skill](../../skills/yui-daily-briefing/SKILL.md) reads `SKILL_DIR`, `YUI_BRIEFING_SPOOL`, and `YUI_BRIEFING_LINK` from the environment its shell commands run in. On Hermes, set them in the profile's `.env`, `SKILL_DIR` as `<Hermes home>/plugins/yui/skills/yui-daily-briefing`, and list the three names under `terminal.env_passthrough` in the profile's `config.yaml`.

## Express cues (api-server)

The api-server forwards no client tools and no `generate_express` cues: its `/v1/chat/completions` emits a `hermes.tool.progress` telemetry event instead of `tool_calls`, because the api-server does not pass a request's tools to its model. The WebSocket transport is the route that carries Express cues.

A browser build calls the api-server directly, so the api-server must list the build's origin in `API_SERVER_CORS_ORIGINS`: it rejects an `Origin` that is not listed.

## Pointers

- The platform plugin's layout and docs: [platform/yui/README.md](platform/yui/README.md)
- Protocol-level chat/STT/TTS wiring: [docs/agent-guide/backend-integration.md](../../docs/agent-guide/backend-integration.md)
