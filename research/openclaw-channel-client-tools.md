# OpenClaw channel plugin: client-tool round-trip to YUI

Issue: yw0nam/YUI#2204, "OpenClaw channel: can a plugin tool round-trip to the YUI client and know its chat?"

## Sources and versions

- Primary (installed): OpenClaw `2026.11.12`, `node_modules/openclaw` under `/Users/nam-young-woo/Desktop/codes/waifu/2026/YUI/.handoffs/any-subagent-logs/2026-11-29-openclaw-live/oc/node_modules/openclaw`. Cited below as `dist/...` and `docs/...` relative to that package root. Read only; nothing was executed.
- Source clone (untrusted, read only): `/private/tmp/claude-501/s/332936797373/scratchpad/oc-src/repo`, commit `f89d1c2e6deb84f75eb8987305d4cbd151829997`, `package.json` version `2026.11.12`. Cited as `src/...` relative to the clone root.
- The installed `docs/` and the clone's `docs/` differ in several files (`diff -rq` shows differences), so every doc citation below is to the installed docs. Source citations are to the clone, which carries the same version number. Minified dist files were checked for constants only where noted.

## Short answers

### 1. Tool registration, manifest, channel scoping

- Registration: `api.registerTool(tool | factory | versioned factory, opts?)` where `opts` is `{ name?, names?, optional?, workspaceAccess?, promptGuidance? }`. Types: `dist/config-contracts-CSpqdCuk.d.ts:62695`, `dist/config-contracts-CSpqdCuk.d.ts:48364` (`OpenClawPluginToolOptions$1`).
- Static manifest: every registered name must be declared in `contracts.tools`. The registrar rejects a registration when the plugin declares nothing (`src/plugins/registry-registrars.ts:357`, "plugin must declare contracts.tools before registering agent tools") and when a name is undeclared (same file, the `undeclared` check before `record.toolNames.push`). Installed docs: `docs/plugins/manifest/capabilities.md:114` ("Runtime `api.registerTool(...)` registrations must match `contracts.tools`"), `docs/plugins/building-plugins.md:363`.
- Names are fixed up front, but presence is per run: the factory is invoked when a run builds its tool list (`src/plugins/tools.ts:603`), and a `null` or `undefined` return removes the tool for that run (`src/plugins/tools.ts:607-614`; installed `docs/plugins/tool-plugins.md:291`, "returns ... `null` or `undefined` to opt out"). Installed `docs/plugins/tool-plugins.md:376` says factories "still declare a fixed tool name up front".
- Channel limiting: there is no channel field on the registration. The supported way is to check the trusted context inside the factory and return `null` for other channels or sessions. `registerTool` itself has no check on plugin kind; it only refuses plugins with a channel registration conflict (`src/plugins/registry-registrars.ts:341-349`). A channel plugin can therefore register tools, but this was not exercised at runtime.

### 2. Execution context (what ties a call to a session, channel, account)

Factory context (`OpenClawPluginToolContextBase`, `dist/config-contracts-CSpqdCuk.d.ts:48237-48358`):

- `sessionKey` (line 48248), `runId` (48254), `sessionId` (ephemeral, regenerated on /new and /reset).
- `messageChannel` (line 48290), `agentAccountId` (48291), `nativeChannelId` (48308), `deliveryContext` (48304), `requesterSenderId`, `senderIsOwner`.
- `agentId`, `workspaceDir`, `config`, `delivery` (48306, host-bound current-route send).

Execute signal: a concrete tool's `execute(toolCallId, params, signal?, onUpdate?)` receives an `AbortSignal` as its third argument (`dist/types-CJHucBjx.d.ts:440`). The signal is not in the factory context. The source wrapper forwards the arguments to the tool (`src/agents/agent-tools.before-tool-call.wrapper.ts:497`); the installed minified wrapper does the same (`dist/agent-tools.before-tool-call.wrapper-CwaV_qzg.mjs`, line 16, `r(...a)`).

The YUI socket can therefore be picked from `agentAccountId` (or the plugin's own account id) plus `sessionKey`. A plugin should key its socket map on `sessionKey`, and it should reject pending YUI requests when `signal` aborts.

Note on the ticket's premise (gateway `chat.send` has no `tools` field): the one client call found, `src/tui/gateway-chat.ts:305-313`, passes `sessionKey`, `agentId`, `sessionId`, `message`, `thinking`, `deliver`, `timeoutMs`, `idempotencyKey` and no `tools`. The server-side `chat.send` schema was not located, so the claim is only partly verified.

### 3. Timeouts and abort

- Per-tool timeout hook: `AgentTool.getExecutionTimeoutMs?(args, { parentTimeoutMs })` (`src/agents/tools/common.ts:48-53`, installed `dist/common-skvqFmT0.d.ts:23`). It is only consulted by the before-tool-call wrapper (`src/agents/agent-tools.before-tool-call.wrapper.ts:488-496`; installed minified line 16). The only other setters are exec and github-publish tools (`src/agents/bash-tools.exec-run.ts:163`, `src/agents/tools/github-publish-tool.ts:224`). `src/plugins/` does not set it, so a `registerTool` tool gets no per-tool execution deadline.
- Core run budget: `DEFAULT_AGENT_TIMEOUT_SECONDS = 48 * 60 * 60` (`src/agents/timeout.ts:13`; installed `dist/timeout-B3hylhqM.mjs`, `DEFAULT_AGENT_TIMEOUT_SECONDS=172800`). This is the per-attempt deadline, configurable with `agents.defaults.timeoutSeconds`; `0` disables it (`src/cli/program/register.agent-turn.ts:46`).
- Session watchdog for in-flight tools: a tool with no explicit deadline is given a quiet deadline of `lastProgress + SESSION_WATCHDOG_QUIET_TOOL_MS`, where the constant is `15 * 60_000` (`src/sessions/session-controller.watchdog-state.ts:5`; installed `dist/session-controller.operation-Dr7R7o6j.mjs`, `9e5`), and the record is built at `src/sessions/session-controller.watchdog.ts:636`. While a tool is in flight, the semantic-stall path is gated by `tools.size === 0` (`src/sessions/session-controller.watchdog.ts:287`, `:594`). A 121 s wait is well under the 15 min quiet window. This is source-read only; not verified at runtime.
- Plugin approval timeout (separate from execution): default 120 s, max 600 s (`src/infra/plugin-approvals.ts:80-81`; installed `dist/plugin-approvals-NfNDMxex.mjs`, `DEFAULT_PLUGIN_APPROVAL_TIMEOUT_MS=12e4`). This applies to approval prompts, not to a tool's own `execute`.
- Codex harness only: ordinary dynamic-tool budget is 90 s by default, capped at 600 000 ms (`docs/plugins/codex-harness-reference/timeouts.md:42` and `:46`). This applies to the Codex app-server harness and not to the generic embedded path that a channel plugin's tools use.
- Tool-owned timeout reporting: a tool may return `details.timedOut: true` plus `timeoutMs` (installed `docs/plugins/tool-plugins.md:473`).

Answer to "can a tool await an external answer for 121 s?": yes on the generic path, as far as the code shows. The run is bounded by 48 h, and an in-flight tool is only flagged after 15 min of no progress. Nothing configures a per-tool timeout for a `registerTool` tool. The only knobs are the global `agents.defaults.timeoutSeconds` and the session watchdog constants. The plugin should enforce its own 121 s deadline and reject pending YUI requests on `signal` abort.

### 4. Cues in the reply instead of a tool

- A channel plugin's outbound adapter receives the reply as a `ReplyPayload`: `sendPayload?(ctx: ChannelOutboundPayloadContext)` with `payload: ReplyPayload` (`dist/config-contracts-CSpqdCuk.d.ts:5101`, `:5320`; `sendText` at `:5325`).
- `ReplyPayload` (`dist/config-contracts-CSpqdCuk.d.ts:1411`) has `text`, `presentation`, `delivery`, `channelData?: Record<string, unknown>` (line 1482), `spokenText`, and others. The hooks `reply_payload_sending` (rewrites the whole payload) and `message_sending` (rewrites text, can cancel) run before channel delivery (installed `docs/plugins/hooks/messages.md:87-90`, `:133-137`).
- So a channel plugin can read cue markers out of the reply text in `sendPayload`/`sendText` or in `reply_payload_sending`, the same shape as Hermes reply segments. The reply payload does not carry tool calls or model-authored structure. Whether the model can set `channelData` directly was not verified.
- Verdict: cues can ride the reply only as text the backend writes, parsed by the plugin. That moves the cue format into backend-side prompt configuration. A structured tool call is the only path that carries a typed cue without parsing.

## Not verified

- Runtime behaviour of a `registerTool` tool that blocks 121 s in a channel session. Only source and docs were read.
- Whether `signal` is forwarded unchanged through every plugin tool binding (`bindPluginToolCallbacks`, called from `src/plugins/tools.ts`), since only the wrapper call site was checked.
- The exact population of `ctx.messageChannel` / `agentAccountId` for a turn that originates in a channel (the d.ts comments were read, not the populating code).
- Whether `touch()` / progress is raised during a long tool, which decides when the 15 min quiet deadline moves.
- Server-side `chat.send` schema in the gateway. Only the TUI client call was read (`src/tui/gateway-chat.ts:305-313`).
- Whether the model can set `ReplyPayload.channelData`.
- Installed `dist` for the wrapper's signal forwarding beyond the `r(...a)` call; the minified names were not mapped.
- The `MAX_PLUGIN_APPROVAL_TIMEOUT_MS` installed constant file (source value `600_000` at `src/infra/plugin-approvals.ts:81` was read).
