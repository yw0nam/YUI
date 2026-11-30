# OpenClaw send-only channel: can a YUI channel plugin deliver cron announcements?

Ticket: [yw0nam/YUI#2189](https://github.com/yw0nam/YUI/issues/2189), parent map [#2188](https://github.com/yw0nam/YUI/issues/2188).
Measured on OpenClaw `2026.11.12` (d8f98b6), installed in the sandbox under `.handoffs/any-subagent-logs/2026-11-29-openclaw-live/oc/`. The sandbox was not `~/.openclaw`. No model provider was used or added. Claims below cite a file I opened (`docs/...` or `dist/...` under the installed package) or a run I made; anything else is marked unverified.

## Answers

1. **Send-only is allowed, and it works.** The probe plugin has no inbound side: no HTTP route, no gateway account adapter, no inbound pipeline. It registered, showed as `installed, enabled`, and `cron run` delivered its announcement. The minimum the run required is listed under "Minimal plugin" below. Which of its parts are strictly required is not isolated; see the gaps.
2. **The outbound send receives** `ChannelOutboundContext`: `text`, `to` (the cron `--to` value), `accountId`, `identity` (agent identity), `kind`, `deliveryPartIndex` and `deliveryPartCount`, plus core-internal fields. It does not receive the cron job id, job name, run id, status or summary. Mapping to YUI `POST /signals`: `text` goes into a signal item, and `source`, `event_type` and `delivery` are constants the plugin sets from its own config, since the context has no urgency flag. `event_id` has to be derived by the plugin; see the mapping section.
3. **Sub-agent completion and cron announce reach the same core send.** Cron goes `deliver-CN2KlBR_` -> `runOutboundDeliveryInternal` -> `deliverOutboundPayloadsCore` -> `sendText`. Sub-agent completion goes `sendMessage` -> `sendDurableMessageBatchCore` -> `runOutboundDeliveryInternal` -> the same core. This is read from `dist/` and not run, since it needs a model turn. **Heartbeat is not established:** the heartbeat runner's send call was not located in this build, and the docs only state that heartbeat replies use the channel's outbound target.
4. **Install:** `openclaw plugins install <path> --link --force --accept-capabilities` (local path, measured). ClawHub is the default source, with `npm:<pkg>`, archive and marketplace forms also listed in `openclaw plugins install --help`. Without `--accept-capabilities` the install refused with "requires capability consent". Config: the plugin declares a `channelConfigs.yui.schema`; the probe used `channels.yui.port` and `channels.yui.logPath`. A real plugin would default the port to YUI's `8770` (`docs/reference/configuration.md:301`). YUI's listener is off unless the **External signals** switch is on (same file, line 298).
5. **Run:** `cron add --announce --channel yui --to probe-target --command-argv '["/bin/echo","hello from yui probe"]'`, then `cron run --wait`. Result: `status: ok`, `completionStatus: succeeded`, `delivered: true`, receipt `messageId: probe-1`, `durationMs: 288`. No model call. `sendText` received `text: "hello from yui probe"`. The throwaway listener on `127.0.0.1:18951/signals` answered 200 and captured the request below.

## Source evidence

- Channel plugins own outbound and inbound is channel-specific: `docs/plugins/sdk-channel-plugins.md` ("What your plugin owns", and "Handle inbound messages": "Inbound message handling is channel-specific").
- Minimal plugin shape: `docs/plugins/sdk-channel-plugins.md` "Package and manifest" (`channels` in `openclaw.plugin.json` marks channel ownership), "Wire the entry point" (`defineChannelPluginEntry`), and `docs/plugins/sdk-entrypoints/define-channel-plugin-entry.md` (the helper calls `api.registerChannel({ plugin })`).
- Outbound surface is required for a channel to be selectable: `dist/channel-resolution-DUdpwfFq.mjs`, `hasOutboundSurface` returns true when `outbound.sendText` exists, or `outbound.deliveryMode === "gateway"`, or `message.send.text` exists.
- Configured-channel check for `--channel`: `dist/channel-selection-CbbyReMt.mjs` (`isPluginConfigured`, `listConfiguredMessageChannels`; errors "Channel is required (no configured channels detected)"). Announce validation: `dist/delivery-channel-validation-CywbYW5V.mjs` (`assertConfiguredAnnounceChannel`, error "delivery.channel is not configured").
- Target resolution: `dist/targets-resolve-shared-B8qfNjKP.mjs`. If `outbound.resolveTarget` is absent, `to` passes through unchanged. A separate message-tool check (`dist/target-errors-CihWlpA7.mjs`, "Unknown target") rejected my target until `messaging.targetResolver` was added; this is the message tool path, not cron.
- Command payloads: `docs/automation/cron-jobs/payloads.md` ("Command payloads"): delivered text is the non-empty stdout, or stderr when stdout is empty, and the same `announce`/`webhook`/`none` modes apply. `docs/automation/cron-jobs/delivery.md` states that `announce` applies to "non-main command or script jobs with chat delivery".
- Cron CLI: `openclaw cron add --help` lists `--announce`, `--channel <channel-plugin-id>`, `--to`, `--command-argv`.
- Outbound context type: `dist/config-contracts-CSpqdCuk.d.ts` (`ChannelOutboundAdapter.sendText?: (ctx: ChannelOutboundContext) => Promise<OutboundDeliveryResult>` at line 5325; `ChannelMessageSendTextContext` at line 3824).
- YUI `/signals` contract: `docs/reference/signals-ingress.md` (envelope fields `source`, `event_type`, `delivery` (`urgent`|`batched`), `event_id`, `occurred_at`; same-`event_id` replacement rule, lines 110-112).

## Minimal plugin

Files live in `$WORK/probe-plugin/` in the sandbox (not in the repo). The plugin source below is exactly what ran in the last successful attempt.

`package.json`:

```json
{
  "name": "yui-send-probe",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "openclaw": {
    "extensions": ["./index.mjs"],
    "channel": {
      "id": "yui",
      "label": "YUI probe",
      "blurb": "Throwaway send-only probe for cron announce delivery."
    }
  }
}

```

`openclaw.plugin.json`:

```json
{
  "id": "yui",
  "channels": ["yui"],
  "name": "YUI send probe",
  "description": "Throwaway send-only channel probe",
  "configSchema": {
    "type": "object",
    "additionalProperties": false,
    "properties": {}
  },
  "channelConfigs": {
    "yui": {
      "schema": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "port": { "type": "number" },
          "logPath": { "type": "string" }
        }
      }
    }
  }
}

```

`index.mjs`:

```js
import { appendFile } from "node:fs/promises";
import { createHash } from "node:crypto";

let seq = 0;

function resolveAccount(cfg, accountId) {
  const section = cfg?.channels?.yui ?? {};
  return { accountId: accountId ?? "default", enabled: true, port: section.port ?? 8770, logPath: section.logPath };
}

async function sendText(ctx) {
  const account = resolveAccount(ctx.cfg, ctx.accountId);
  const { cfg, ...rest } = ctx;
  const sanitized = JSON.parse(JSON.stringify(rest, (k, v) => (typeof v === "function" ? "[fn]" : v)));
  await appendFile(account.logPath, JSON.stringify({ at: Date.now(), ctxKeys: Object.keys(ctx), ctx: sanitized }) + "\n");
  const id = createHash("sha256").update(`${ctx.to}\n${ctx.text}`).digest("hex").slice(0, 16);
  const body = {
    signals: [{ kind: "openclaw_announce", text: ctx.text }],
    envelope: { source: "openclaw", event_type: "cron_announce", delivery: "batched", event_id: id, occurred_at: Date.now() },
  };
  const res = await fetch(`http://127.0.0.1:${account.port}/signals`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  await appendFile(account.logPath, JSON.stringify({ at: Date.now(), postStatus: res.status }) + "\n");
  seq += 1;
  return { messageId: `probe-${seq}`, channel: "yui" };
}

const plugin = {
  id: "yui",
  meta: { id: "yui", label: "YUI probe", selectionLabel: "YUI probe", docsPath: "", blurb: "probe", order: 999 },
  capabilities: { chatTypes: ["direct"] },
  config: {
    listAccountIds: () => ["default"],
    resolveAccount,
    inspectAccount: (cfg, accountId) => ({ accountId: accountId ?? "default", enabled: true, configured: true }),
    isConfigured: () => true,
  },
  messaging: { targetResolver: { looksLikeId: () => true, hint: "any string" } },
  outbound: { deliveryMode: "direct", sendText },
};

export default {
  id: "yui",
  name: "YUI send probe",
  description: "Throwaway send-only channel probe",
  register(api) {
    api.registerChannel({ plugin });
  },
};

```

Notes on what was needed, from the failing and passing attempts:
- `openclaw plugins validate` reports "plugin entry does not expose tool or feature authoring metadata". That check is for tool/feature plugins; `plugins lint` passes.
- A `channelConfigs.yui.schema` with `additionalProperties: false` rejects unknown keys. `enabled` was rejected, so it is not a valid key for the channel config.
- Attempt 1 (no `inspectAccount`/`isConfigured`, no `messaging`): `cron add` failed with `delivery.channel is not configured: yui`.
- Attempt 2 (added `inspectAccount` and `isConfigured`): same error.
- Attempt 3 (added `messaging.targetResolver`): `cron add` succeeded. The cause is not isolated; attempt 3 differs from attempt 2 only by `messaging`, but I did not rerun attempt 2 without the other fields.
- Not tried: removing `meta`, `capabilities` or `outbound.deliveryMode` individually; omitting `setup` (the probe has no `setup`, and the plugin loaded).

## Mapping to YUI `POST /signals`

From the actual `sendText` context in the run (`probe-out/send-log.jsonl`):

| Context field | Value in the run | Use in the envelope |
|---|---|---|
| `text` | `"hello from yui probe"` | `signals[0].text` (or a richer item the plugin builds) |
| `to` | `"probe-target"` | not part of the envelope; the plugin decides what to do with it |
| `accountId` | `"default"` | plugin account selection |
| `identity` | `{"name":"main"}` | optional, for `label` |
| `sessionKey` | key present, value absent in this run | not usable |
| `deliveryQueueId` | key present, value absent in this run | would be a stable id if set; unverified |
| (absent) | job id, job name, run id, status, summary | none; the plugin cannot see them |

The plugin sets `source`, `event_type` and `delivery` from its own config. `event_id` is the probe's `sha256(to + "\n" + text)` prefix. That has a consequence: two identical announcements in the same buffer replace each other under the same-`event_id` rule (`docs/reference/signals-ingress.md` lines 110-112). The context has no stable per-job id, so the design question is whether to accept that or to use `deliveryQueueId` once it is observed set.

The probe body captured by the listener for the cron run:

```json
captured requests: 2
{
 "at": 1796022652.28004,
 "method": "POST",
 "path": "/signals",
 "headers": {
  "host": "127.0.0.1:18951",
  "connection": "keep-alive",
  "content-type": "application/json",
  "accept": "*/*",
  "accept-language": "*",
  "sec-fetch-mode": "cors",
  "user-agent": "node",
  "accept-encoding": "gzip, deflate",
  "content-length": "213"
 },
 "body": "{\"signals\":[{\"kind\":\"openclaw_announce\",\"text\":\"hello from yui probe\"}],\"envelope\":{\"source\":\"openclaw\",\"event_type\":\"cron_announce\",\"delivery\":\"batched\",\"event_id\":\"3fe356d1dfb104e8\",\"occurred_at\":1796022652274}}"
}

```

The body as a raw string, for comparison: `{"signals":[{"kind":"openclaw_announce","text":"hello from yui probe"}],"envelope":{"source":"openclaw","event_type":"cron_announce","delivery":"batched","event_id":"3fe356d1dfb104e8","occurred_at":1796022652274}}`

The cron run result (abridged to the delivery part): `{"intended": {"channel": "yui", "to": "probe-target", "source": "explicit"}, "receipts": [{"channel": "yui", "to": "probe-target", "accountId": "default", "messageId": "probe-1"}], "delivered": true}`

The YUI side was not run. Whether the character speaks the item depends on how the client renders signal items (`docs/reference/client-context.md`), which was not checked here.

## Gaps and blockers

- Heartbeat delivery through the channel: not established. Needs a heartbeat run, which needs a model provider this sandbox does not have.
- Sub-agent announce: established by reading `dist/` only. Needs a sub-agent run, which needs a model.
- Which plugin parts are strictly required: not isolated (see the attempts above).
- The health monitor marked the probe account `stopped` and logged one restart attempt (`[health-monitor] yui:default: restarting (reason: stopped)`, first run only). Delivery still succeeded in the later run. Long-run effect not measured.
- The sandbox gateway also ran an agent turn for `agent:main:main` that failed to reach the pre-existing `lanrouter` provider (`ECONNREFUSED`, `gateway-run2.log` 16:10:07-16:10:13). I did not trigger it and its origin is not established.
- Sandbox state: the probe plugin was uninstalled with `--keep-files` and `channels.yui` was removed. The earlier session's `lanrouter` provider and Responses endpoint remain in `state/openclaw.json`; not changed here.

## Captured run

`openclaw cron run` at `2026-11-30T16:10:52+09:00`. The listener process is the throwaway `probe-out/listener.py`, which appended each request to `probe-out/signals-captured.jsonl`. The entry below is the cron run's request:

```json
captured requests: 2
{
 "at": 1796022652.28004,
 "method": "POST",
 "path": "/signals",
 "headers": {
  "host": "127.0.0.1:18951",
  "connection": "keep-alive",
  "content-type": "application/json",
  "accept": "*/*",
  "accept-language": "*",
  "sec-fetch-mode": "cors",
  "user-agent": "node",
  "accept-encoding": "gzip, deflate",
  "content-length": "213"
 },
 "body": "{\"signals\":[{\"kind\":\"openclaw_announce\",\"text\":\"hello from yui probe\"}],\"envelope\":{\"source\":\"openclaw\",\"event_type\":\"cron_announce\",\"delivery\":\"batched\",\"event_id\":\"3fe356d1dfb104e8\",\"occurred_at\":1796022652274}}"
}

```
