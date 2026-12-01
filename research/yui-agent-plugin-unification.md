# YUI agent plugins: can the Hermes and OpenClaw plugins share one implementation?

Issue: yw0nam/YUI#2208 (wayfinder:research, part of #2188).

## Question

Can the Hermes Agent YUI plugin (Python, in-process) and the OpenClaw YUI plugin (JS/TS, in the Node gateway) share one implementation, one language or one shared core, and at what cost?

## Short answer

- **No single in-process implementation.** Hermes loads a plugin only as a Python package with `register(ctx)` (`hermes-agent/hermes_cli/plugins_loader.py:820-822`). OpenClaw loads native plugins in-process as JS/TS (`openclaw/docs/plugins/architecture.md:117`, `openclaw/docs/plugins/building-plugins.md:31`). Neither host runs the other's language.
- **Sharing is possible only for data** (contract fixtures, the built-in tool-name list, a conformance runner), or through **an out-of-process bridge**. A bridge does not remove the per-agent code: each agent still needs its own adapter, and neither agent's external protocol carries all five required capabilities (start turn, stream reply, client tools, agent-started delivery, tool status) without gaps (see the capability table).
- **Feasible route: A.** Keep one in-process adapter per agent (Python for Hermes, TS for OpenClaw) and share the push contract through machine-readable fixtures that both test suites run. Recommended. The bridge (B) and a non-Python plugin (C) are feasible only as thin shims around a sidecar, and each costs more than A without closing the gaps.
- **OpenClaw has a working path today** for turns and client tools: its HTTP Responses endpoint takes client function tools (`integrations/openclaw/README.md:17-19`, `openclaw/docs/gateway/openresponses-http-api.md:110-120`). Its gap is agent-started speech and push-only features (`integrations/openclaw/README.md:21-25`).

## Sources read

- YUI worktree `/Users/nam-young-woo/Desktop/codes/waifu/2026/YUI-agent-a17219758dbb03606` (branch `agent-a17219758dbb03606`, HEAD a9e8f531): `docs/reference/push-transport.md` (806 lines), `docs/reference/client-tools.md`, `integrations/hermes/platform/yui/` (`__init__.py`, `plugin.yaml`, `src/transport/adapter.py`, `src/**`, `tests/`), `integrations/openclaw/README.md`, `src-tauri/src/mcp_host/snapshot.rs`, `src/contract/builtin-client-tools.json`, `src/app/turn/push/*.conformance.test.ts`.
- Hermes Agent `/Users/nam-young-woo/.hermes/hermes-agent`, commit `ae2a81ccc00e9b7c06301523e5bb09608397149c` (`fix(cloud): answer 'not signed in to Nous Portal' with 409, not 401`).
- OpenClaw `2026.11.12` at `/Users/nam-young-woo/Desktop/codes/waifu/2026/YUI/.handoffs/any-subagent-logs/2026-11-29-openclaw-live/oc/node_modules/openclaw` (`package.json` version field; docs under `docs/plugins/`, `docs/gateway/`, `docs/cli/acp.md`; the bundle `dist/logs-chat-CUeTJ2fB.mjs`, `dist/closed-object-CP71yugl.mjs`).

Hermes paths below are relative to the Hermes root; OpenClaw paths are relative to the OpenClaw package root; YUI paths are relative to the worktree.

Measured sizes (wc -l): Hermes plugin `src/` 3,212 lines across `transport` 1,240, `express` 391, `speech` 222, `activity` 422, `tools` 258, `turns` 227, `asks` 184, `commands` 268; `tests/` 4,935 lines. The issue's "about 3,300" is close to the `src/` total.

## Findings: Route A (each agent in-process, own language)

**Hermes side (Python, in-process).**
- Entry: `integrations/hermes/platform/yui/__init__.py:44-88` (`register(ctx)`): `register_platform` with `adapter_factory`, `check_fn`, `cron_deliver_env_var="YUI_HOME_CHANNEL"`, and hooks `subagent_start/stop`, `on_stream_delta`, `pre_tool_call`, `post_tool_call`, `post_api_request`.
- The adapter is `YuiAdapter(BasePlatformAdapter)` at `integrations/hermes/platform/yui/src/transport/adapter.py:149`, serving `/ws` at `:199-203`, and it imports Hermes internals (`gateway.platforms.base`, `tools.approval`, `tools.clarify_gateway`) at `:27-33`.
- The manifest declares the platform with async delivery: `integrations/hermes/platform/yui/plugin.yaml` (`kind: platform`, `provides_hooks`).
- The Hermes loader requires `__init__.py` with `register(ctx)` (`hermes_cli/plugins_loader.py:820-822`). The only exception is a manifest-only language pack (`hermes_cli/plugins_loader.py:654-658`).
- `ctx.register_platform` takes `adapter_factory(PlatformConfig) -> BasePlatformAdapter` (`hermes_cli/plugins_context.py:587-600`).
- `ctx.register_tool` puts a tool in the global registry (`hermes_cli/plugins_context.py:272-276`).
- Hook names include `pre_tool_call`, `post_tool_call` (`hermes_cli/plugins.py:114`), `on_stream_delta` (`:119`), `subagent_start`, `subagent_stop` (`:141`). `VALID_HOOKS` spans `hermes_cli/plugins.py:113-143`.

**OpenClaw side (TS, in-process).**
- Native plugins "are loaded in-process and register capabilities into a central registry. Managed instances load JavaScript through Node and compile TypeScript source when needed" (`docs/plugins/architecture.md:117`).
- The package entry is `package.json` `openclaw.extensions` (example `docs/plugins/building-plugins.md:77-78`). Published plugins must point at built JS (`docs/plugins/building-plugins.md:196-197`).
- Channels register with `api.registerChannel(...)` (`docs/plugins/architecture.md:51`). An inbound webhook is `api.registerHttpRoute({ path, auth, handler })` (`docs/plugins/sdk-channel-plugins.md:754-766`). I found no documented WebSocket upgrade route for plugins (grep of `docs/plugins/*.md` for "websocket" and "upgrade" returned no plugin-route hit). Long-lived work uses `api.registerService` (`docs/plugins/sdk-runtime/gateway-and-nodes.md:13-19`).

**What can be shared with no code in the other language.**
- `src/contract/builtin-client-tools.json` is already read at compile time by the Rust MCP host (`src-tauri/src/mcp_host/snapshot.rs:154-157`) and by a Vitest test (`src/io/chat/tools/builtin-client-tools.test.ts:2`). It is the existing precedent for sharing JSON contract data across languages, and `docs/agent-guide/project-structure.md:69` documents it.
- The push transport has prose (`docs/reference/push-transport.md`) and TS types (`src/contract/types.ts`) but no machine-readable schema or backend-side fixture set. The repo's fixture directories hold only `fixtures/sanitize-stem-cases.json` and `fixtures/voice-id-cases.json` (`fixtures/`). The client-side conformance tests (`src/app/turn/push/turn-feed.conformance.test.ts:1-4`, `turn-output.conformance.test.ts`) check one logical reply through two transports; no Python or TS backend runs them.
- Candidates for shared fixtures, all stated in `docs/reference/push-transport.md`: frame size caps (`:98-106`), delegation limits (`:109-117`), tool-call waits (`:127-134`), reconnect and 4401 rules (`:142-152`), `hello`/`ready` shape (`:154-236`), and the `render`/`speech`/`turn_end` frame rules (`:366-485`).
- Not shareable as-is: the express segmentation and speech logic (Python, `src/express/segments.py`, `src/speech/speech.py`), which runs on Hermes's `on_stream_delta`; and the Hermes hooks.

## Findings: Route B (one out-of-process bridge, any language)

A bridge owns the push server to YUI: `hello`/`ready`, turn ids, render segmentation, frame caps, reconnect and 4401. It still needs one adapter per agent. Per protocol:

**Hermes api-server** (`gateway/platforms/api_server.py`).
- Start turn: `POST /v1/chat/completions` and `POST /v1/responses` (`api_server.py:1571-1572`), `POST /api/sessions/{id}/chat` (`api_server.py:3038`), `POST /v1/runs` (`gateway/platforms/api_server_runs.py:286`).
- Stream: SSE chat stream at `api_server.py:3084`. Tool progress is the SSE event `hermes.tool.progress` (`gateway/platforms/api_server_openai_routes.py:971`, `:1180`).
- Client tools: **no**. Chat Completions reads only `messages`, `stream`, `model` (`api_server_openai_routes.py:881-884`, `:941`). Responses reads `input`, `instructions`, `previous_response_id`, `conversation`, `store`, `stream` (`:1387-1396`). `tools` appears only in idempotency fingerprints (`:94`, `:107`, `:1012`).
- Agent-started delivery: no unsolicited route found. Run events are per run (`api_server_runs.py:1257` events route). Cron jobs exist (`api_server.py:3337` create job), but whether their output reaches an external SSE client was not verified.

**Hermes ACP** (`acp_adapter/`, package `agent-client-protocol==0.9.0`, `pyproject.toml:450`; entry `acp_adapter/entry.py:163`).
- Start turn: `prompt(...)` (`acp_adapter/server.py:871`). Cancel: `server.py:700-716`.
- Stream: `agent_message_chunk` updates via `session_update` (`server.py:893`, `:902`, `:1060`).
- Tool status: `build_tool_start` / `build_tool_complete` (`server.py:192`, `:203`).
- Approvals: `request_permission` bridge (`acp_adapter/permissions.py:78-133`).
- Client tools: no ACP tool-call RPC. The client can pass MCP servers in `new_session` (`server.py:673`, `_register_session_mcp_servers` at `:472-482` supports stdio, HTTP, SSE). That is a candidate route for client tools through a YUI-hosted MCP server. Not verified end to end.
- Agent-started delivery: no. `session_update` calls sit only in the prompt flow (`server.py:893-1088`) and in usage and session-info helpers (`server.py:426-468`). A grep of `acp_adapter/` for `async_delegation`, `notify` and `drain` found no completion path outside a prompt.

**Hermes tui_gateway** (JSON-RPC, `tui_gateway/ws.py:1-4`, mounted under `/api/ws` by `hermes_cli/web_routers/chat_ws.py:1-4`, auth `:12-15`).
- Start turn: `prompt.submit` (`tui_gateway/methods_prompt.py:841`). Stop: `session.interrupt` (`tui_gateway/methods_session_interrupt.py:70`).
- Stream: `message.start` and `message.delta` (`tui_gateway/prompt_turn.py:785`; `session_notifications.py:415`); `reasoning.delta` (`tui_gateway/agent_callbacks.py:139`).
- Tool status: `tool.start` and `tool.complete` (`tui_gateway/agent_callbacks.py:88`, `:77`).
- Agent-started delivery: yes. The per-session notification poller routes kanban, loop and delegation events to the owning session (`tui_gateway/session_notifications.py:1-4`, `:104`; `tui_gateway/prompt_turn.py:474`); a loop wakeup starts a turn with `message.start` (`session_notifications.py:405-415`).
- Client tools: no. A grep for `client_tool`, `register_tool`, `tool.result` and `tool_result` in `tui_gateway/` found only result-metadata helpers (`tui_gateway/tool_progress.py:64`, `agent_callbacks.py:156`).
- Caveat: this is the dashboard's internal wire (`web_routers/chat_ws.py`), not a documented external protocol.

**OpenClaw gateway WebSocket protocol** (`docs/gateway/protocol/`).
- Start turn: `chat.send` (`dist/logs-chat-CUeTJ2fB.mjs:9`, `ChatSendParamsSchema`) and `sessions.send` (`docs/gateway/protocol/rpc-session-control.md:113`).
- Client tools: **no field**. `ChatSendParamsSchema` is `closedObject(...)` (`dist/logs-chat-CUeTJ2fB.mjs:9`), and `closedObject` sets `additionalProperties: false` (`dist/closed-object-CP71yugl.mjs`). A `tools` key would be rejected. `toolBindings` exists (`RunToolBindingsSchema`, a record of at most 16 unknown values); its meaning was not verified. The other route is the node model: `node.pluginTools.update` publishes agent-visible tool descriptors from a paired node, and `node.invoke` runs them (`docs/gateway/protocol/handshake.md:405-415`; `docs/gateway/protocol/rpc-devices-nodes-and-approvals.md:50-60`). That needs node pairing and a command allowlist.
- Stream: `chat` events `delta` and `final`, with `error` and `aborted` (`docs/gateway/protocol/rpc-bootstrap-and-events.md:280-300`).
- Tool status: `agent` events with `stream: "tool"` and `session.tool` events (`docs/gateway/protocol/presence.md:235-241`; `rpc-bootstrap-and-events.md:325-327`); tool boundaries flush text (`rpc-bootstrap-and-events.md:292`).
- Agent-started delivery: partly. `sessions.messages.subscribe` streams a session's transcript and message events (`docs/gateway/protocol/rpc-session-control.md:99`; `rpc-bootstrap-and-events.md:194-196`), and subagent child rows carry `spawnedBy` and `subagentRunState` (`rpc-bootstrap-and-events.md:124`, `:163-169`). Whether a cron run's output reaches a subscriber was not verified.

**OpenClaw HTTP Responses** (`docs/gateway/openresponses-http-api.md`), the route the repo's OpenClaw integration uses today.
- Start turn and stream: the endpoint; Chat Completions streaming tool chunks are documented at `docs/gateway/openai-http-api.md:230-232`. Responses streaming was not read in full.
- Client tools: **yes**. `tools: [{ type: "function", ... }]` (`openresponses-http-api.md:74-75`, `:110-114`); a call returns a `function_call` item and the client continues with `function_call_output` (`:110-120`). `tool_choice` narrows the set (`:75`, `:120`).
- Current YUI status: "the gateway hands the app's tools to its model in one model call and returns the calls to the client" (`integrations/openclaw/README.md:17-19`). What does not work: Codex-runtime models get no tools; agent-started speech; push-only features (`integrations/openclaw/README.md:21-25`).
- Agent-started delivery: no. The endpoint is request-scoped (`openresponses-http-api.md:91-120`).

**OpenClaw ACP bridge** (`openclaw acp`, `docs/cli/acp.md:1-12`). Forwards ACP prompts to the Gateway over WebSocket. Prompt, streaming text (`docs/cli/acp.md` "Thought streaming" and "Tool streaming" rows at `:38-40`) and exec approvals are implemented. Per-session MCP, client filesystem and client terminal methods are unsupported (`docs/cli/acp.md:42-44`). Structured questions are not relayed (`:48`). Client tools: no. Agent-started delivery: not in the doc.

## Findings: Route C (non-Python Hermes plugin, non-JS OpenClaw plugin)

**Hermes.** No non-Python plugin kind was found. A plugin directory needs `__init__.py` (`hermes_cli/plugins_loader.py:820-822`). The supported out-of-process pattern is a sidecar: `python_runtime: external`, where "the plugin manages its own interpreter/venv" (`website/docs/developer-guide/adding-platform-adapters.md:623`; the key is accepted by `hermes_cli/plugins_manifest.py:38`). That keeps a Python shim in-process. The shim still has to return a `BasePlatformAdapter` from `adapter_factory` (`hermes_cli/plugins_context.py:587-600`; base class `gateway/platforms/base.py:1780`). Whether the shim can avoid subclassing it was not verified.
- Host isolation (`plugins.isolation: host`) moves Python plugin code to one process per profile (`hermes_cli/plugin_host.py:1-18`, `hermes_cli/plugin_isolation.py:1-30`). It refuses `register_platform` (`hermes_cli/plugin_isolation.py:42`), so the YUI adapter cannot run there.

**OpenClaw.** Native plugins are JS/TS in-process (`docs/plugins/architecture.md:117`). CLI backend plugins are text-only inference backends (`docs/plugins/cli-backend-plugins.md:17-19`). The agent harness surface is for "bundled or trusted native plugins" only (`docs/plugins/sdk-agent-harness.md:9-11`). A grep of `docs/plugins/` for "out-of-process" and "out of process" found no loader for non-JS plugins. The `bundles.md` stdio MCP servers (`docs/plugins/bundles.md:275-316`) are MCP tools, not channel plugins. So an OpenClaw channel would be a TS shim that spawns or calls a sidecar; whether a plugin can host a WebSocket server inside the Node gateway was not verified.

## Protocol capability table

Each cell says Yes, No, Partly, or Not verified, with its citation. Columns: Hermes in-process (plugin API); Hermes api-server (HTTP); Hermes ACP; Hermes tui_gateway (`/api/ws`); OpenClaw gateway WS; OpenClaw HTTP Responses; OpenClaw plugin API (in-process).

| Capability | Hermes in-process | Hermes api-server | Hermes ACP | Hermes tui_gateway | OpenClaw gateway WS | OpenClaw Responses | OpenClaw plugin API |
|---|---|---|---|---|---|---|---|
| (1) Start a turn | Yes: `handle_message` (`src/transport/adapter.py:637`), push `turn` (`:498`) | Yes: `/v1/chat/completions`, `/v1/responses` (`api_server.py:1571-1572`) | Yes: `prompt` (`acp_adapter/server.py:871`) | Yes: `prompt.submit` (`methods_prompt.py:841`) | Yes: `chat.send` (`logs-chat-CUeTJ2fB.mjs:9`) | Yes: request endpoint (`openresponses-http-api.md`) | Yes: `registerChannel` inbound (`architecture.md:51`; `sdk-channel-plugins.md:747-790`) |
| (2) Stream the reply | Yes: `on_stream_delta` (`plugins.py:119`); push `speech` (`adapter.py:704`) | Yes: SSE (`api_server.py:3084`) | Yes: `agent_message_chunk` (`server.py:893`) | Yes: `message.delta` (`prompt_turn.py:785`) | Yes: `chat` delta/final (`rpc-bootstrap-and-events.md:280-300`) | Yes for Chat Completions (`openai-http-api.md:230-232`); Responses not read | Yes, in-process; channel draft streaming (`sdk-channel-outbound.md:288`) |
| (3) Client tools | Yes: `register_tool` (`plugins_context.py:272`) plus push `tool_call` (`adapter.py:747`) | No: `tools` not read (`api_server_openai_routes.py:881-884`, `:1387-1396`) | Not in ACP; client MCP servers (`server.py:472-482`), not verified end to end | No: no client-tool RPC (grep) | No: `chat.send` is closed (`logs-chat-CUeTJ2fB.mjs:9`); node route `node.pluginTools.update` (`handshake.md:405-415`) | Yes: `tools`, `function_call` (`openresponses-http-api.md:74-75`, `:110-120`) | Yes, in-process `api.registerTool` (`tool-plugins.md:163`, `:320`); channel-turn use not verified |
| (4) Agent-started delivery (cron, delegations) | Yes: `subagent_start/stop` hooks; adapter `send` path (`adapter.py:836`); manifest grants async delivery (`plugin.yaml`) | Not found (run events are per run, `api_server_runs.py:1257`) | No: `session_update` only in prompt flow (`server.py:893-1088`) | Yes: `session_notifications.py:104`, `:405-415` | Partly: `sessions.messages.subscribe` (`rpc-session-control.md:99`); cron output not verified | No: request-scoped | Yes: `subagent_spawned/ended/progress` (`hooks/reference.md:278-281`); `cron_changed` (`:289-290`); `before_agent_reply` with `cron`/`heartbeat` triggers (`hooks.md:43`); `registerService` (`gateway-and-nodes.md:13-19`) |
| (5) Tool status | Yes: `pre_tool_call`/`post_tool_call` (`plugins.py:114`) to `tool_status` (`adapter.py:765`) | Yes: `hermes.tool.progress` (`api_server_openai_routes.py:971`, `:1180`) | Yes: `tool_call` start and complete (`server.py:192`, `:203`) | Yes: `tool.start`, `tool.complete` (`agent_callbacks.py:88`, `:77`) | Yes: `agent` stream `tool`, `session.tool` (`presence.md:235-241`; `rpc-bootstrap-and-events.md:325-327`) | Yes: `function_call` items (`openresponses-http-api.md:110-114`) | Yes: `before_tool_call` (`hooks.md:170`), `after_tool_call` (`hooks/reference.md:152`) |

## Unverified items

- Whether a Hermes cron job's output reaches an external api-server SSE client (Hermes route B).
- Whether a Hermes ACP client's MCP server (YUI-hosted) can carry YUI client tools end to end, including `tool_result` return.
- Whether OpenClaw `sessions.messages.subscribe` receives cron-run output (route B).
- Whether `toolBindings` on `chat.send` (`dist/logs-chat-CUeTJ2fB.mjs:9`) can carry tool schemas.
- Whether an OpenClaw plugin can host a WebSocket server inside the Node gateway (no documented WebSocket route).
- Whether a Hermes Python shim can avoid subclassing `BasePlatformAdapter` for `register_platform`.
- Responses streaming tool events in OpenClaw (only Chat Completions streaming was read).
- Callers of `tools/async_delegation` completion events in Hermes outside `tui_gateway` (not searched).
- No test was run: this is documentation and source reading only.

## Recommendation

**Feasible route: A, with shared contract fixtures.** Keep the Python adapter for Hermes. Build the OpenClaw channel as an in-process TS module. Share data, not code:

1. Move the frame rules from `docs/reference/push-transport.md` into JSON fixtures (frame in, expected reply out, for `hello`/`ready`, `turn`, `render`/`speech`/`turn_end`, `tool_call`/`tool_result`, `delegations`, `error`, the 4401 close, and the frame caps). Both a pytest runner (Hermes) and a Vitest runner (OpenClaw) load them. `src/contract/builtin-client-tools.json` already follows this pattern.
2. Keep OpenClaw turns and client tools on the Responses endpoint, which already works (`integrations/openclaw/README.md:17-19`).
3. Build OpenClaw agent-started delivery on the plugin hooks and `registerService` (`docs/plugins/hooks/reference.md:278-290`; `gateway-and-nodes.md:13-19`), not on the request endpoint.

**Cost.** Not measured: the OpenClaw channel must implement the push server (the full frame set in `push-transport.md`), the express segmentation and delegation store, and the tool-call round trip in TS. The Hermes side already exists at 3,212 `src/` lines (measured). The shared part is the fixtures plus the builtin-tool JSON. Duplicated: the WebSocket server, `hello`/`ready`, turn-id minting, express segmentation, the delegation store, and frame caps.

**Route B** (one Go or Rust bridge) would still need two agent adapters. It also loses features: Hermes api-server has no client tools and no agent-started output; ACP has no agent-started output; the OpenClaw gateway WS has no tools field. The Hermes route with the most features is the internal `tui_gateway` wire (streaming, tool status, agent-started delivery), but it has no client tools and is not a stable external protocol. Route B costs more than A and adds a process to ship and supervise.

**Route C** (Python shim, or TS shim, around a sidecar) is only worth it if the owner wants one non-Python push server for both agents. The shim still has to implement each host's adapter or channel interface, so it adds a layer without removing per-agent code.
