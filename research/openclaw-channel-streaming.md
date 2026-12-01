# OpenClaw channel streaming options for YUI (research for #2203)

Question: can a non-bundled OpenClaw channel plugin receive the agent's reply while it is being written, in pieces small enough for YUI's sentence-by-sentence `speech` frames, and through which API?

## Sources and aliases

Read-only. Nothing was executed (no package binary, no install, no build).

| Alias | Location |
| --- | --- |
| `OC/` | `/Users/nam-young-woo/Desktop/codes/waifu/2026/YUI/.handoffs/any-subagent-logs/2026-11-29-openclaw-live/oc/node_modules/openclaw/` (version 2026.11.12) |
| `SRC/` | `/private/tmp/claude-501/s/332936797373/scratchpad/oc-src/repo/` (commit f89d1c2e; its `package.json` also says 2026.11.12) |
| `YUI/` | this worktree |

`OC/dist/*.mjs` is minified: one line holds many statements, so the line numbers cite the physical line in the file. Snippets were located with Python string search because the `ugrep` alias in this shell rejects some regex forms.

YUI side: `integrations/hermes/platform/yui/src/speech/speech.py:36-60` (`on_stream_delta` receives one token per call, filtered to `kind == "text"`).

## Short answer

- Yes, a non-bundled plugin can see reply text before the final payload. There are three usable routes. None requires a hook grant for the reply-text APIs themselves.
  1. **Block replies** (core-chunked, sentence boundaries possible). Delivered through the channel's own `delivery.deliver`.
  2. **`replyOptions.onPartialReply`** (cumulative text, at most one call per 75 ms). The plugin splits sentences itself.
  3. **`api.runtime.events.onAgentEvent`** (global listener for `assistant` stream events, which carry `delta`). The plugin filters by `runId` and splits sentences itself. This is the closest to Hermes's per-token feed, and it has the least support in the code (no bundled consumer).
- Hook routes (`llm_output`) are post-call and need `plugins.entries.<id>.hooks.allowConversationAccess: true`. They are not streaming.
- Best fit for sentence speech: **block streaming with a sentence chunker**, delivered through `deliver`. It needs a few settings, most of them global to OpenClaw (see Q3). Measurement was not run.

## Q1. Every API that shows reply text before the final payload

| # | API | Granularity | Evidence |
| --- | --- | --- | --- |
| A | Block replies: core chunker emits completed blocks, delivered via the channel's `delivery.deliver` | Sentence, if `breakPreference: "sentence"`; otherwise paragraph/length. Default min 800, max 1200 chars | Chunker sentence search: `OC/dist/embedded-agent-block-chunker-CqZdGg0I.mjs:25` (regex `/[.!?](?=\s)|(?:[!?]|(?<!\d)\.)$/g`, applied only when `breakPreference` is not `newline`, and the paragraph loop is skipped for `sentence`). Defaults: `OC/dist/block-streaming-BSY-vZPx.mjs:3` (`DEFAULT_BLOCK_STREAM_MIN=800`, `MAX=1200`, idle `1e3`), `:6` (`breakPreference` accepted values, `minChars`/`maxChars` from `agents.defaults.blockStreamingChunk`). Chunker fed per message update: `OC/dist/embedded-agent-subscribe-C25XBqyQ.mjs:21` (`blockChunker.append`, `drain({force:false, emit: emitBlockChunk})`). Block emit to dispatcher: `OC/dist/dispatch-from-config-BYXsVSzY.mjs:25-26`, kind tag `block` at `:23`. Docs: `OC/docs/concepts/streaming.md:43-98`, `:166-186`. |
| B | `replyOptions.onPartialReply` | Cumulative `text` plus `delta` and `replace`. Throttled: at most one callback per 75 ms; pending appends are merged, not dropped | Type: `OC/dist/config-contracts-CSpqdCuk.d.ts:66611` (`PartialReplyPayload`), `:66739` (`onPartialReply` on `GetReplyOptions`). Throttle and call: `OC/dist/embedded-agent-subscribe-C25XBqyQ.mjs:37` (`drainPartialReply`, `r.nextPartialReplyAt=a+75`, `callback:()=>e.onPartialReply?.(o)`, `mergeStreamAppend`). Docs: `OC/docs/concepts/streaming.md:17-22`. |
| C | `replyOptions.onBlockReplyQueued` | Block-level, after core decides to queue it. Type comment says "synchronously when logically emitted"; see the discrepancy below | Type `OC/dist/config-contracts-CSpqdCuk.d.ts:66750-66752`. Forwarded: `OC/dist/dispatch-from-config-BYXsVSzY.mjs:30`. Invoked only when `t.queued`, and after the outcome is `delivered`: `OC/dist/dispatch-from-config-BYXsVSzY.mjs:26`. |
| D | `replyOptions.onAssistantMessageStart`, `onReasoningStream`, `onItemEvent`, `onToolStart` | Lifecycle or progress signals, not answer text | `OC/dist/config-contracts-CSpqdCuk.d.ts:66748`, `:66767`. |
| E | `api.runtime.events.onAgentEvent(listener)` (global) | Assistant stream events: `{stream:"assistant", data}` where `data` carries `text`, `delta`, `replace`. Published per delivery record (appends may be merged while the previous record is still pending) | Binding: `OC/dist/runtime-QfDF0FPv.mjs:17`. Listener registry and dispatch: `OC/dist/agent-events-BB0mYKku.mjs:5`. Publish: `OC/dist/embedded-agent-subscribe-C25XBqyQ.mjs:37` (`publishAgentEvent(u, …)` inside `emitAssistantStreamDataSafely`). Types: `OC/dist/config-contracts-CSpqdCuk.d.ts:1284` (`AgentEventPayload`), `:45019`. Docs: `OC/docs/plugins/sdk-runtime/state-and-system.md:135-139`. Per-run filtering uses `runId`, which a channel can set in `replyOptions` (`GetReplyOptions.runId`, `:66635`; ClickClack does this at `SRC/extensions/clickclack/src/inbound.ts:241`, `:281`). |
| F | `llm_output` hook | Once per model call, after it finishes. `assistantTexts: string[]`, not a stream | Event type `OC/dist/config-contracts-CSpqdCuk.d.ts:25362-25382`. Harness invocation: `OC/dist/lifecycle-hook-helpers-9VfWMcyt.mjs:5`. Docs: `OC/docs/plugins/hooks/reference.md:145`. |
| G | `reply_dispatch` hook (claim) | The plugin owns generation; it receives the `dispatcher` but no agent deltas | Event `OC/dist/config-contracts-CSpqdCuk.d.ts:25094`; context with `dispatcher` at `:25450-25454`; result `:25474`. Docs: `OC/docs/plugins/hooks/reference.md:169`. |
| H | `message_sending`, `reply_payload_sending` (modify/gate) | Outbound payloads, not a stream. Not needed for reading text | `OC/docs/plugins/hooks/reference.md:165-166`. Not in the conversation-access list (see Q2). |
| I | `runEmbeddedAgent` (SDK runtime, starts a new turn) | Its params carry `onAgentEvent`, `onBlockReplyFlush`, `blockReplyChunking`, but not `onBlockReply` or `onPartialReply` | `OC/dist/config-contracts-CSpqdCuk.d.ts:44807`, `:43727` (type body), `:43875-43892`. Docs: `OC/docs/plugins/sdk-runtime/agent.md` (runEmbeddedAgent section). This is for plugin-started turns, not channel replies. |

Discrepancy (C): the type comment at `OC/dist/config-contracts-CSpqdCuk.d.ts:66750-66751` says `onBlockReplyQueued` fires "synchronously when a block reply is logically emitted, before async delivery drains". The code I read calls it only after the queued delivery resolves as `delivered` (`OC/dist/dispatch-from-config-BYXsVSzY.mjs:26`). Treat its timing as the code's, not the comment's.

Not a route: `OC/docs/plugins/sdk-channel-outbound.md` documents no partial or block callback (its only streaming section is the live-preview lifecycle, lines 276-342).

### How bundled channels consume these (implementation)

- Telegram passes `disableBlockStreaming` (`SRC/extensions/telegram/src/bot-message-dispatch-turn.ts:244`), `onPartialReply` (`:263`), `onBlockReplyQueued` (`:279`), `onAssistantMessageStart` (`:306`).
- Discord: `SRC/extensions/discord/src/monitor/message-handler.process.ts:665-672` (`disableBlockStreaming`, `onPartialReply: payload => draftPreview.updateFromPartial(payload.text)`). Its draft preview uses `EmbeddedBlockChunker` for block-mode chunks (`SRC/extensions/discord/src/monitor/message-handler.draft-preview.ts:99`).
- ClickClack (closest to a non-bundled example): progress via `onItemEvent` (`SRC/extensions/clickclack/src/inbound.ts:256-262`), final text via `delivery.deliver` (`:284-299`), `blockStreaming: true` capability (`SRC/extensions/clickclack/src/channel.ts:90`). It does not consume `onPartialReply` or block text directly.

## Q2. Permission and config for a non-bundled (installed) plugin

| Route | Needs | Evidence |
| --- | --- | --- |
| Block replies (A) | Core: `agents.defaults.blockStreamingDefault: "on"` (default `off`), or the turn's `replyOptions.disableBlockStreaming: false`. Chunker: `agents.defaults.blockStreamingChunk`. Coalescing: plugin `ChannelPlugin.streaming.blockStreamingCoalesceDefaults`. No hook grant. | Core gate: `OC/dist/get-reply-s4bu12a5.mjs:34` (`Q = disableBlockStreaming===false || (disableBlockStreaming!==true && blockStreamingDefault==='on')`). Option type: `OC/dist/config-contracts-CSpqdCuk.d.ts:66890`. Coalesce defaults from the plugin: `OC/dist/block-streaming-BSY-vZPx.mjs:3` (`u = getChannelPlugin(c)?.streaming?.blockStreamingCoalesceDefaults`). Type: `OC/dist/config-contracts-CSpqdCuk.d.ts:4284-4288`, `:6568`. Chunk config is read from `agents.defaults` only: `OC/dist/block-streaming-BSY-vZPx.mjs:6`. |
| `*.streaming.block.enabled` | Not read by core for a generic channel. Only bundled channel code calls the resolver (`resolveChannelStreamingBlockEnabled`, `OC/dist/streaming-L5RwfkL2.mjs:11`; callers are bundled Discord/Telegram/etc.). A non-bundled plugin can import the same helper from `openclaw/plugin-sdk/channel-outbound` (`OC/dist/plugin-sdk/channel-outbound.js:5`) and pass the result as `replyOptions.disableBlockStreaming`. | Doc claim that it forces block streaming per channel: `OC/docs/concepts/streaming.md:68-69`, `:224-226`. Doc scope "bundled channels": `OC/docs/concepts/messages.md:170`. The docs disagree; the code supports "bundled only" for the config key. |
| `onPartialReply` (B) | Nothing beyond the plugin being loaded. The plugin's `replyOptions` value is wrapped and forwarded by core. | Forwarding: `OC/dist/dispatch-from-config-BYXsVSzY.mjs:30`. `replyOptions` type omits only `onBlockReply` and `onPreparedBlockReply`: `OC/dist/config-contracts-CSpqdCuk.d.ts:34181`. Dispatch entry: `:34172-34175`. |
| `onBlockReplyQueued` (C) | Nothing beyond loading. | `OC/dist/dispatch-from-config-BYXsVSzY.mjs:30`; type `OC/dist/config-contracts-CSpqdCuk.d.ts:66752`. |
| `onAgentEvent` (E) | No grant seen. `runtime.events` is bound unconditionally in the runtime object. Permission layers were not fully traced. | `OC/dist/runtime-QfDF0FPv.mjs:17`. Not verified: any gating outside this object. |
| `llm_output` (F) | `plugins.entries.<id>.hooks.allowConversationAccess: true` for a non-bundled plugin. Otherwise the hook is blocked at registration. | Gate: `OC/dist/loader-runtime-load-CiyRxsLs.mjs:67` (`registerTypedHook`, message "non-bundled plugins must set … allowConversationAccess=true"). Policy: `OC/dist/hook-policy-decisions-DtkkRrTZ.mjs:2`. List of gated hooks: `OC/dist/hooks-CHYzBCoR.mjs:21` (includes `llm_input`, `llm_output`, `before_agent_finalize`, `agent_end`, `before_agent_run`, `before_channel_ingress`). Docs: `OC/docs/plugins/hooks.md:125-130`. Incognito sessions never dispatch `llm_input`/`llm_output`: `OC/docs/plugins/hooks.md:142`. |
| `message_sending`, `reply_payload_sending`, `reply_dispatch` | No conversation-access grant (not in the gated list). | `OC/dist/hooks-CHYzBCoR.mjs:21` (`message_sending:{modifyingTimeoutMs:15e3}`, no `conversationAccess`). |
| Channel-side wiring | The plugin passes `replyOptions` and a `delivery` adapter to `runtime.channel.inbound.dispatch` (ClickClack pattern). | `SRC/extensions/clickclack/src/inbound.ts:271-299`. Docs: `OC/docs/plugins/sdk-channel-inbound.md:370-374`. |

Also needed for sentence-sized blocks:

- Human pacing must be off: `agents.defaults.humanDelay.mode` defaults to `off`, but `natural` adds 800-2500 ms between blocks (`OC/docs/concepts/streaming.md:208-220`).
- Discord, Signal and Slack default coalescing to `{minChars:1500, idleMs:1000}` (`OC/docs/concepts/streaming.md:205-206`). A plugin's own `blockStreamingCoalesceDefaults` overrides this (`OC/dist/block-streaming-BSY-vZPx.mjs:3`).

## Q3. Best fit for sentence-by-sentence delivery, and measurability

Recommendation: **block replies (route A)**, one `deliver` call per block, mapped to one `speech` frame per block.

Why:
- The chunker, not the plugin, finds sentence boundaries, and it protects fenced code and tables (`OC/docs/concepts/streaming.md:166-186`).
- The send goes through the channel's own `delivery.deliver` (`SRC/extensions/clickclack/src/inbound.ts:284`), the normal channel send path.

Settings it needs (all global to OpenClaw except the coalesce default):

```json
{
  "agents": { "defaults": {
    "blockStreamingDefault": "on",
    "blockStreamingBreak": "text_end",
    "blockStreamingChunk": { "minChars": 1, "maxChars": 800, "breakPreference": "sentence" },
    "humanDelay": { "mode": "off" }
  } }
}
```

Plus, in the plugin: `streaming: { blockStreamingCoalesceDefaults: { minChars: 1, idleMs: 0 } }`. Note: `idleMs: 0` is allowed by the clamp (`OC/dist/block-streaming-BSY-vZPx.mjs:3`, `clampPositiveInteger(..., {min:0, max:5000})`); whether it flushes each block immediately was not verified.

Caveats for YUI:
- The sentence regex is ASCII only (`OC/dist/embedded-agent-block-chunker-CqZdGg0I.mjs:25`). It splits on `. ! ?` followed by whitespace, or `!`/`?`/`.` at buffer end (not after a digit). CJK full stops (`。`) and `…` are not split points. Relevant for Korean replies that use `。`.
- Chunks are per-sentence only when drains run between sentence ends. The chunker emits up to the last sentence boundary in the buffer (`OC/dist/embedded-agent-block-chunker-CqZdGg0I.mjs:25`). Several sentences can come out in one block when deltas arrive in bursts.
- Global config: `blockStreamingChunk` and `blockStreamingDefault` affect every channel. Per-turn override is `replyOptions.disableBlockStreaming: false` (`OC/dist/get-reply-s4bu12a5.mjs:34`), but the chunk size stays global.
- Whether the final `deliver` re-sends text already streamed as blocks was not verified (see below). That would double-speak.

Fallbacks:
- **Route B (`onPartialReply`)** if YUI must not change global config. The plugin does its own sentence split on cumulative `text`, at ≤ 1 call per 75 ms. No config needed.
- **Route E (`onAgentEvent`)** if token-level fidelity is required. It is the nearest equivalent to Hermes's `on_stream_delta`. Cost: global listener filtered by `runId`, plugin-side splitting, and no bundled consumer to copy.

Measurement: **NOT RUN.** No model provider is configured in this sandbox, and the package was not executed. A later run needs: a configured provider, the plugin loaded, and timestamps for each `deliver` call against the model's token stream, for both Route A and Route B.

## Not verified

- Whether `onAgentEvent` `assistant` events fire per token in practice (publish is per delivery record, with merging; `OC/dist/embedded-agent-subscribe-C25XBqyQ.mjs:37`). Needs a run.
- Whether the channel `deliver` callback receives the block kind (`block` at `OC/dist/dispatch-from-config-BYXsVSzY.mjs:23`). Only the dispatcher side was traced.
- Whether the final `deliver` re-sends text already streamed as blocks. Docs cover only media and exact-duplicate finals (`OC/docs/concepts/streaming.md:139-164`).
- Whether `reply_payload_sending` / `message_sending` run per block payload. The hook gating was read at `OC/dist/deliver-prepare-zNMs9Q-d.mjs:9`, but the block call path was not traced into it.
- Whether `before_agent_finalize` deferral (`OC/docs/concepts/streaming.md:141-149`) also holds back `onAgentEvent` assistant events. Docs name only blocks and previews.
- Whether `sourceReplyDeliveryMode` (default automatic) suppresses block delivery for a plugin that does not use the message tool.
- Whether `idleMs: 0` coalescing flushes immediately.
- Whether `runId` set in `replyOptions` reaches the embedded run and its `onAgentEvent` events unchanged end to end (ClickClack relies on it; no test read).
- Whether `events.onAgentEvent` has any permission gate outside the runtime object (`OC/dist/runtime-QfDF0FPv.mjs:17`).
- Doc vs code on `*.streaming.block.enabled`: streaming.md says it forces block streaming per channel; messages.md:170 and the code say bundled channels only. The code reading here is for OpenClaw 2026.11.12.
- `textMode: "delta"` semantics (`OC/docs/plugins/sdk-channel-plugins.md:573-590`) were read from docs only.
- Hermes side: only `speech.py:36-60` was read in this worktree. The YUI push-transport frame rules in `docs/reference/push-transport.md` were not checked against this design.

## Measurement

NOT RUN. Reason: no model provider is configured in the sandbox, and the OpenClaw package must not be run under this task's rules. No latency, sentence-boundary or duplicate-text numbers are claimed.
