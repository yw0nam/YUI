# OpenClaw channel inbound path

Research for yw0nam/YUI#2206. Read-only pass; nothing committed, posted, or run.

Sources and versions:

- **OC** = installed package `openclaw` 2026.11.12 (`package.json` version field), at `/Users/nam-young-woo/Desktop/codes/waifu/2026/YUI/.handoffs/any-subagent-logs/2026-11-29-openclaw-live/oc/node_modules/openclaw`. Docs and `dist/*.d.ts` were read from here.
- **CL** = OpenClaw clone at `/private/tmp/claude-501/s/332936797373/scratchpad/oc-src/repo`, commit `f89d1c2e6`. Behaviour (`src/`, `extensions/`) was read from here. Treated as data.
- Paths below are relative to OC or CL as marked. Line numbers are from `sed -n` / `cat -n` reads in this session.
- Caveat: the `.d.ts` types come from the installed package, the behaviour from the clone. Whether the two match at the source level is not verified.

---

## 1. Required pieces for a non-bundled inbound path

| Piece | Status | Source |
|---|---|---|
| Route resolution (`agentId`, `sessionKey`, `dmScope`) | REQUIRED. `dispatch` takes a `route` object; the routed turn type makes it non-optional. | OC `dist/config-contracts-CSpqdCuk.d.ts:34206-34211`; CL `extensions/a2a/src/inbound.ts:46-56`; CL `extensions/clickclack/src/access.ts:109-114` |
| `ctxPayload` (built context) | REQUIRED. `dispatch` needs a built context. The record/session fields (`recordInboundSession`, `storePath`, `routeSessionKey`) are omitted from the dispatch type, so core supplies them. | OC `d.ts:34156`, `d.ts:34206-34210`; CL `extensions/clickclack/src/inbound.ts:202-240` |
| Required context facts: `from`, `sender`, `conversation`, `route`, `reply`, `message` | REQUIRED by the builder's param type (non-optional fields). Both a2a and ClickClack fill all six. | OC `d.ts:34306-34311`; CL `a2a/src/inbound.ts:90-119`; CL `clickclack/src/inbound.ts:202-240` |
| `channelIngress` | OPTIONAL to core dispatch, but the docs say a result entering the context must be the exact ingress result with a binding. Core dispatch does not reject a missing value (no `channelIngress` check found in `src/channels/turn/` or `src/plugin-sdk/channel-inbound.ts`). Missing value means participant evidence is `unknown` in the audit. ClickClack returns early without it. | OC `d.ts:34324` (type optional); OC `docs/plugins/sdk-channel-ingress.md:92-97`; CL `src/channels/message-access/admission-evidence.ts:341-349` (empty results give `unknown`); CL `extensions/clickclack/src/inbound.ts:60-62` |
| Access policy (`ingress.resolveStable` / `resolve` with `dmPolicy`, `allowFrom`) | REQUIRED in practice. Core dispatch does not enforce sender access; the plugin must gate on `admission === "dispatch"` before dispatch. | CL `extensions/a2a/src/inbound.ts:57-76`; CL `extensions/clickclack/src/inbound.ts:60-62`; CL `src/channels/message-access/runtime-types.ts:288-300`; `dmPolicy` values: CL `src/config/zod-schema.core.ts:473` (`pairing`, `allowlist`, `open`, `disabled`) |
| Trusted identity (`verified` / `asserted`) | REQUIRED only to claim a trust level. The plugin's own transport boundary must bind the identity; message content does not. | OC `docs/plugins/sdk-channel-ingress.md:182-199` |
| Pairing | OPTIONAL. Use `dmPolicy: "allowlist"` and skip pairing for one owner. Pairing requires the plugin to implement the pairing API. | OC `docs/channels/pairing.md:98-99`; OC `docs/plugins/sdk-channel-ingress.md:274` (`mayPair: false` for non-message events) |
| `deliver` or `deliverWithProviderMessageSending` | REQUIRED (one of the two). The core-managed variant has `deliver` non-optional. | OC `d.ts:34100-34105`, `d.ts:34108-34119` |
| `onError`, `durable`, `botLoopProtection`, `toolsAllow`, `replyOptions` | OPTIONAL by type. ClickClack and a2a set `onError`; `durable` is only needed for media replies (ClickClack throws on media without it). | OC `d.ts:34096-34104`, `d.ts:34166`; CL `clickclack/src/inbound.ts:284-326`; CL `a2a/src/inbound.ts:177-180` |
| Durable ingress monitor (`createChannelIngressMonitor`) | OPTIONAL. Used when a channel must persist accepted events before dispatch. Not in the a2a or ClickClack lines read. | OC `docs/plugins/sdk-channel-outbound.md:26-33` |
| Runtime entry points for a registered plugin | `runtime.channel.inbound.{ingress, buildContext, dispatch, run}`. For a registered channel, `ingress` and `buildContext` are wrapped by the host with the plugin's owner record. | OC `d.ts:65408-65422`; OC `docs/plugins/sdk-channel-inbound.md:53-63`; CL `src/plugins/registry-runtime-channel.ts:82-99` |

Notes:

- `runtime.channel.inbound.buildContext` for a registered plugin is the host-wrapped builder (`registry-runtime-channel.ts:82-99`). The standalone `buildChannelInboundEventContext` import is the non-authoritative one (OC `docs/plugins/sdk-channel-inbound.md:32-38`). A non-bundled plugin should use the runtime entry, not the import.
- `runtime.channel.inbound.run(...)` runs ingest, classify, preflight, resolve, record, dispatch, and finalize for a raw event (OC `docs/plugins/sdk-channel-inbound.md:46-49`, `:137-146`). Neither a2a nor ClickClack uses it in the lines read. It was not traced further.

---

## 2. Smallest correct inbound path for one local authenticated client

Model: a2a (`extensions/a2a/src/inbound.ts`). It is the closest existing path: a fixed peer allowlist, a stable subject, a resolved ingress, a built context, and a `deliver` callback. ClickClack is the second reference for `runId` and the dispatch shape.

The sketch is illustrative. **Not compiled or run.**

```ts
// Illustrative only. Not compiled or run.
// Assumes `runtime` is the plugin's registered channel runtime and `cfg` the root config.

const OWNER = "local-owner"; // single local client; the WS token check is the plugin's own boundary

// 1. Route. a2a:46-56 (plugin-sdk routing); ClickClack access.ts:109-114 (runtime routing).
const route = runtime.channel.routing.resolveAgentRoute({
  cfg,
  channel: "yui",
  accountId,
  peer: { kind: "direct", id: OWNER },
});

// 2. Ingress. a2a:57-72. contextBinding is required because the result enters the context
//    (sdk-channel-ingress.md:92-97). The binding must match the context built in step 3.
const ingress = await runtime.channel.inbound.ingress.resolveStable({
  channelId: "yui",
  accountId,
  cfg,
  identity: { key: "sender", entryIdPrefix: "yui-entry" },
  subject: { stableId: OWNER },
  conversation: { kind: "direct", id: OWNER },
  contextBinding: {
    agentId: route.agentId,
    sessionKey: route.sessionKey,
    messageId,
    inboundEventKind: "user_request",
  },
  dmPolicy: "allowlist",
  allowFrom: [OWNER],
});
if (ingress.ingress.admission !== "dispatch") return; // a2a:73-76

// 3. Context. a2a:90-119.
const ctxPayload = runtime.channel.inbound.buildContext({
  channel: "yui",
  accountId,
  messageId,
  timestamp: Date.now(),
  from: `yui:${OWNER}`,
  sender: { id: OWNER, name: "owner" },
  conversation: { kind: "direct", id: OWNER },
  route: {
    agentId: route.agentId,
    dmScope: route.dmScope,
    accountId,
    routeSessionKey: route.sessionKey,
    dispatchSessionKey: route.sessionKey,
  },
  reply: { to: `yui:${OWNER}`, originatingTo: `yui:${OWNER}`, replyToId: messageId },
  message: { body: text, bodyForAgent: text, rawBody: text, commandBody: text },
  channelIngress: ingress,
});

// 4. Dispatch. a2a:164-181; ClickClack inbound.ts:272-303 and :241/:281 (runId).
const abort = new AbortController(); // see Q3
const result = await runtime.channel.inbound.dispatch({
  cfg,
  channel: "yui",
  accountId,
  route: { agentId: route.agentId, dmScope: route.dmScope, sessionKey: route.sessionKey },
  ctxPayload,
  replyOptions: { runId: turnRunId, abortSignal: abort.signal },
  delivery: {
    deliver: async (payload, info) => {
      if (info.kind === "final" && payload.text) sendToClient(turnId, payload.text); // a2a:171-175
    },
    onError: (error) => sendToClient(turnId, { error: String(error) }), // a2a:177-180
  },
});

// 5. Non-dispatch outcomes. a2a:203-230.
if (result.admission.kind !== "dispatch" || !result.dispatched) {
  // report refusal or no-dispatch to the client
}
```

What is left out and why:

- **Durable ingress monitor:** optional (OC `docs/plugins/sdk-channel-outbound.md:26-33`). Skip it for a loopback client that can retry.
- **Pairing and group policy:** not needed for one owner. `dmPolicy: "allowlist"` with one `allowFrom` entry.
- **`dmScope`:** a2a pins `per-account-channel-peer` for untrusted peers (`a2a/src/inbound.ts:52-55`). The owner's client may use the default. Choice not traced.

---

## 3. Reply delivery and stop/abort mapping

### 3a. Reply payload to the plugin

- `deliver(payload: ReplyPayload$1, info)` for core-managed delivery (OC `dist/config-contracts-CSpqdCuk.d.ts:34100-34105`).
- `payload` fields used: `text` (`d.ts:1411-1413`). The type also carries `fallbackText`, `mediaUrls`, `mediaUrl`, `presentation`, and more (`d.ts:1411-1420`, `OutboundReplyPayload` `d.ts:31756-31775`). Only `text` was read in full in this session.
- `info.kind` is `"tool" | "block" | "final"` (CL `src/auto-reply/reply/reply-dispatcher.types.ts:17`, `:52-53`). a2a only completes its task on `final` (`a2a/src/inbound.ts:172-175`). ClickClack sends any non-empty `text` and throws if the payload has media and no durable path (`clickclack/src/inbound.ts:285-292`).
- Terminal outcome: `replyOptions.onAgentRunTerminalOutcome(outcome)` reports `"completed"` or a failure. A cancelled run reports neither (a2a comment, `a2a/src/inbound.ts:161-162`; callback `:192-199`).
- Dispatch result: `result.admission.kind`, `result.dispatched`, `result.dispatchResult.deferredToActiveRun` (`a2a/src/inbound.ts:203-230`).

### 3b. Client stop to OpenClaw chat abort

YUI's `stop` frame names `turn_ids`; a backend stops those turns and sends each its `turn_end` (`docs/reference/push-transport.md:329-345`, YUI worktree). OpenClaw has three ways to stop a run:

| Route | What it does | Source | Usable by a plugin? |
|---|---|---|---|
| `replyOptions.abortSignal` (an `AbortController` the plugin owns) | The dispatch lifecycle merges it with its own signals (`AbortSignal.any`), so aborting it stops pre-dispatch and dispatch work. | OC `d.ts`: `GetReplyOptions.abortSignal` (CL `src/auto-reply/get-reply-options.types.ts:216-217`); CL `src/auto-reply/reply/dispatch-from-config.lifecycle.ts:163-177`, `:561`, `:569-573` | Yes. The plugin passes it in `dispatch`. Whether it stops an in-flight model call end to end was not traced. |
| `chat.abort` gateway method (`{ sessionKey, runId?, ... }`) | User-facing Stop. `sessionKey` is required; `runId` is optional and addresses one run. | CL `packages/gateway-protocol/src/schema/logs-chat.ts:483-490`; handler `src/gateway/server-methods/chat-abort-handler.ts:67`, `:655`; `src/gateway/chat-abort.ts:371` (`abortChatRunById`), controller forwards to `requestRpcSourceCancellation` at `:243-247` | Only through `dispatchGatewayMethod` from `openclaw/plugin-sdk/gateway-method-runtime` (CL `src/plugin-sdk/gateway-method-runtime.ts:30-46`). That requires an authenticated plugin HTTP or RPC scope with `contracts.gatewayMethodDispatch: ["authenticated-request"]` (CL `src/plugins/registry-registrars-network.ts:51`). Whether a channel's WebSocket handler gets that scope was not verified. |
| `replyOptions.runId` | Sets the run's id so an abort can address it. ClickClack derives it from the message id. | CL `extensions/clickclack/src/inbound.ts:241`, `:281` | Yes |

Mapping for YUI: keep a map from `turn_id` to `{ runId, AbortController }` when the `turn` frame dispatches. On `stop`, for each listed `turn_id` that is outstanding, call `abort()` on its controller. Ignore unknown ids, as the YUI spec does (`push-transport.md:340-344`). Do not abort by session key alone, since that would also stop turns the client did not name (`push-transport.md:342`). Whether `chat.abort` without `runId` aborts every run in the session was not verified.

---

## Conflicts between the issue's context and the source

1. **Line numbers.** The issue cites the channel-ingress passage at `sdk-channel-inbound.md:30-43`. The passage is at OC `docs/plugins/sdk-channel-inbound.md:32-45`.
2. **Standalone builder vs runtime builder.** The issue says `buildChannelInboundEventContext` is non-authoritative. True for the standalone import (OC `docs/plugins/sdk-channel-inbound.md:32-38`). A registered plugin's `runtime.channel.inbound.buildContext` is host-wrapped (CL `src/plugins/registry-runtime-channel.ts:82-99`). Implementers should use the runtime entry.
3. **Missing `channelIngress` is not rejected by core.** The issue frames `"unsupported"` as the only omission. Core dispatch does not reject a missing value. The audit reports `unknown` (CL `admission-evidence.ts:341-349`), and ClickClack returns early (CL `clickclack/src/inbound.ts:60-62`). The docs say a result without a binding "must not be passed as `channelIngress`" (OC `sdk-channel-ingress.md:96-97`).
4. **ClickClack dispatch range.** The issue's `inbound.ts:272-285` is correct. The dispatch starts at line 272 and the `delivery` block runs to line 326.
5. **Two ingress shapes.** The doc example nests `dmPolicy` under `policy` with `resolve` (OC `sdk-channel-ingress.md:36-54`). a2a passes `dmPolicy` and `allowFrom` at top level with `resolveStable` (CL `a2a/src/inbound.ts:57-72`). The type accepts both (CL `runtime-types.ts:288-300`). Not a contradiction, but the sketch follows a2a.

---

## Unverified

- Whether a registered channel's WebSocket handler is allowed the `authenticated-request` gateway scope, so it can call `dispatchGatewayMethod` for `chat.abort`.
- Whether `chat.abort` without `runId` stops only the named session's run or all runs.
- Whether aborting `replyOptions.abortSignal` stops an in-flight model call end to end. Only the dispatch lifecycle wiring was read.
- Whether a loopback WebSocket token check counts as a `verified` identifier under the ingress rules.
- Whether `resolveStable` needs an explicit `event` for direct messages. a2a does not pass one.
- The full required-field set of `ReplyPlanFacts` and `MessageFacts` (only the builder's param type was read).
- Whether ClickClack or a2a uses `createChannelIngressMonitor` in the lines not read (a2a `inbound.ts:1-24` only grepped; ClickClack `inbound.ts:66-150` not read).
- How a plugin registers as a channel and loads (manifest, `registerChannel`). Not traced.
- Whether the installed `dist/*.js` behaviour matches the clone at `f89d1c2e6`. Only the `.d.ts` files and the clone source were read.
- The sketch compiles and runs. It has not been checked.
