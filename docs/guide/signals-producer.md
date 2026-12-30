---
description: "Send events from n8n, a cron job or a coding-agent hook to YUI's local HTTP ingress."
---

# Send signals from a producer

A producer is a program on your machine that posts a signal group to YUI's loopback ingress: an n8n workflow, a cron job, or a coding-agent hook.

```mermaid
sequenceDiagram
  participant P as Producer
  participant Y as YUI
  participant C as Character
  participant B as Brain
  P->>Y: POST /signals
  Y->>C: Hand the group to her window
  C->>C: Buffer it, or fire a turn now
  C->>B: Send the signal as client context
  B-->>C: Words, or silence
```

The signal carries facts, not a script. The brain decides what she says.

The work takes five steps:

1. [Pick a class](#pick-a-class)
2. [Write a label](#write-a-label)
3. [Include the evidence](#include-the-evidence)
4. [Choose an `event_id`](#choose-an-event-id)
5. [Send it](#send-it)

## Pick a class

`delivery` decides when she hears about a signal, and never what she says.

| Value | Use it when |
|---|---|
| `urgent` | The user should hear it right away. |
| `batched` | It can wait for the next batch. |

Drop a signal by not sending it: `delivery` has no drop value.

A reminder the user asked for, such as "remind me at 3", also carries `"interruption_level": "time-sensitive"` in the envelope. It then reaches the user in a Focus or a Rest. Put it on nothing else. [Requested reminders](../reference/signals-ingress.md#requested-reminders) holds the rules.

## Write a label

`label` is one optional line on where the signal came from: `devbox · tmux yui:2 · YUI (main)`. A label over 120 code points is cut to 119 and `…`.

## Include the evidence

The backend speaks from the signal alone, so include the facts that show what changed: the relevant excerpt, value, or output. Put terminal text under its untrusted-content line. A bare state-change signal that needs a follow-up read call is not enough.

This covers coding-agent Thread signals too: the signal carries the evidence in its items or points to Thread entries that hold it, not only the state.

## Choose an event_id

`event_id` names the thing the signal is about. Keep it stable for that thing, and a later buffered group replaces the earlier one in place instead of adding a second.

A `<session_id>:<phase>` pair works for a hook, and a run id for a workflow.

## Send it

Turn on **Signals from other programs** in Settings → Talk first → Advanced. The ingress listens on the port shown there, **Local notification port**, `8770` by default, and a change of either takes effect on the next launch. Post to one of two routes:

- `POST /signals` wakes the main window's character.
- `POST /presets/<id>/signals` wakes the character bound to preset `<id>`.

While **Signals from other programs** is on, **Add or manage characters** on **Character** puts **Copy notification URL for** _name_ on each character row except the active one.

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
  -H 'Content-Type: application/json' \
  -d '{"signals":[{"kind":"build","status":"failed"}],
       "envelope":{"source":"build-monitor","event_type":"build.failed",
                   "delivery":"urgent","event_id":"9f1c:build-failed",
                   "label":"devbox · tmux yui:2 · YUI (main)",
                   "occurred_at":1787449000000}}' \
  http://127.0.0.1:8770/signals
```

A `200` means the ingress accepted the wire shape and attempted to emit the batch. It confirms neither receipt nor delivery.

## Limits

| Limit | Value |
|---|---|
| The request body | 64 KiB; a larger body receives HTTP 400. |
| One signal item | 16 KiB serialized; a larger item receives HTTP 400 and no item of that request is delivered. |
| Buffers | Five groups. A batched overflow keeps source and title in a list of 20 titles with the rest counted; urgent and reminder drop the oldest. |
| Connections | 64 open at once, with one request per connection. |
| Connection timeouts | Headers within 5 seconds, body within 10. |

## Tips

- Reuse one `event_id` for a resend, so the pending group is replaced rather than added.
- Read the HTTP code. A `503` means the preset's pet window is closed, so no window receives the group.

## Go deeper

[Signals ingress](../reference/signals-ingress.md) holds every route, envelope field and delivery rule.
