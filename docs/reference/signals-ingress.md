---
description: "The contract for POST /signals, the local HTTP ingress that external producers send events to in YUI."
---

# Signals ingress

External producers send signal groups to the loopback HTTP ingress with `POST /signals`, and a YUI-hosted MCP server sends them as an MCP notification. This page is the contract for both: the routes, the envelope fields, the two delivery classes, the requested reminder, and the validation that accepts or refuses a request.

A backend author or agent reads it to build a producer the client accepts, and to know when the client turns a group into a turn.

The [producer guide](../guide/signals-producer.md) walks through writing a producer.

```mermaid
flowchart TD
  P["Producer"] -->|"POST /signals"| M["Bare route: main"]
  P -->|"POST /presets/{id}/signals"| W["Bound pet window pet-id"]
  M --> G{"Wire shape valid?"}
  W --> G
  G -->|"no"| E["HTTP 400, 403, 404, 405, 421 or 503"]
  G -->|"yes"| A["HTTP 200: batch emitted to the target window"]
  A --> V{"Envelope valid?"}
  V -->|"no, signals on"| X["Group dropped, one warning"]
  V -->|"time-sensitive"| R{"Pipeline idle and she is not away?"}
  R -->|"yes"| T["Turn"]
  R -->|"no"| Q["Reminder buffer"]
  Q --> T
  V -->|"urgent"| N{"User present and pipeline idle?"}
  N -->|"yes"| T
  N -->|"no"| U["Urgent buffer"]
  V -->|"batched"| B["Batch buffer; leaves at a lull or after 30 minutes"]
  U --> T
  B --> T
```

```mermaid
sequenceDiagram
  participant P as Producer
  participant I as Ingress
  participant C as Client
  participant B as Buffer
  participant K as Backend
  P->>I: POST a signals array and an envelope
  I->>I: Check Host and Origin
  I->>C: Emit the batch to the target window
  I-->>P: 200, the wire shape was accepted
  C->>C: Validate the envelope
  alt the envelope is invalid
    C->>C: Drop the group and log one warning
  else time-sensitive
    C->>K: Fire at once when the pipeline is idle and she is not away
    C->>B: Otherwise hold in the reminder buffer
    B->>K: One turn for all that wait, on the idle edge, her return or an OS idle tick
  else urgent
    C->>K: Fire at once when present and idle
    C->>B: Otherwise hold in the urgent buffer
    B->>K: One urgent catch-up turn on the present or idle edge
  else batched
    C->>B: Hold in the batch buffer
    B->>K: One turn at a lull or the 30-minute bound; else it rides the next turn
  end
  K-->>C: Reply
```

## The request

The ingress refuses a request whose `Host` is missing or not `127.0.0.1`, `localhost` or `::1` with 421, and a request whose `Origin` names another host with 403.

The request body contains a `signals` array and a delivery envelope:

```json
{
  "signals": [{ "kind": "workflow", "status": "complete" }],
  "envelope": {
    "source": "n8n",
    "event_type": "workflow_done",
    "delivery": "batched",
    "event_id": "run-8812",
    "occurred_at": 1787449000000
  }
}
```

Signal items are arbitrary opaque JSON values. The client transports and renders them without interpreting their meaning.

## Routes

One listener on one port serves every window, and the path chooses the recipient.

| Path | Recipient |
|---|---|
| `/threads/<id>` | The Thread store, no window; see [Threads](./threads.md) |
| `/signals` | `main`: the main window's character, whichever preset is active |
| `/avatar/state`, `/avatar/perch-targets`, `/avatar/command`, `/relations` | `main` |
| `/presets/<id>/signals` | `pet-<id>`: the pet window bound to preset `<id>`, and no other window |
| `/presets/<id>/avatar/state`, `/presets/<id>/avatar/perch-targets`, `/presets/<id>/avatar/command`, `/presets/<id>/relations` | `pet-<id>`; that window answers the request |
| any other path under `/presets/`, including a route name outside the routes above | none: HTTP 404 |
| an unknown path under `/avatar/` | none: HTTP 404 |
| any other unknown bare path | none: HTTP 400 |
| a preset id that exists while its pet window is closed | none: HTTP 503 |

The `/avatar/state` answer, bare or under `/presets/<id>/`, is `{ body, output }`. Its `body.position` is that pet window's top-left in screen points: logical points, top-left origin, y down.

`body` carries the snapshot body facts: `posture`, `since`, `for_min`, `place`, `holding`, `mouth`, `away`, `position`, `moving`, `vrm_id` and `vrm_label`, plus [`doze`](client-tools.md#the-doze-in-the-state-snapshot) in the armchair and [`window_push`](client-tools.md#the-window-push-in-the-state-snapshot) after she moved a window aside. `output` is `{ voice, bubble }`. Private facts such as `frontmost`, `mood`, `relations` and `characters` stay off the unauthenticated loopback route.

### Preset ids

`<id>` is one path segment of ASCII letters, digits, `_` and `-`; the prefix itself, an id with no route after it, an empty id, and an id with any other byte all receive 404.

The listener is loopback-only and carries no authentication, so a local caller can tell which preset ids exist by the 404 and 503 replies; the ids are opaque keys, not secrets.

## Envelope fields

| Field | Valid value |
|---|---|
| `source` | Non-empty string identifying the producer |
| `event_type` | Non-empty string identifying the producer-defined event type |
| `delivery` | Exactly `"urgent"` or `"batched"` |
| `interruption_level` | Optional: exactly `"time-sensitive"`, for a [requested reminder](#requested-reminders); any other value makes the envelope invalid |
| `event_id` | Non-empty opaque string |
| `label` | Optional string: the producer's one-line origin |
| `occurred_at` | Finite epoch-millisecond number in the inclusive range `-8.64e15` through `8.64e15`, representable as an ISO-8601 date |

There is no fallback timestamp.

### The event_id field

A group replaces a buffered group with the same `event_id` and the same sending plugin in the same buffer, at its position; a group without a plugin matches only another without one.

A group with the same `event_id` from the same plugin waiting in another buffer is removed; a group with the same `event_id` from another plugin, or from none, stays. A restored group is dropped when any buffer already holds its same-id group. A delivered group is not compared.

A plugin can also change or take back a group that still waits, without starting a turn ([Update a sent group](#update-a-sent-group)).

### The label field

The `label` is the producer's one-line origin, for example `devbox · tmux yui:2 · YUI (main)`. Over 120 code points it is cut to 119 code points plus `…` and the request is accepted; a non-string label makes the envelope invalid.

The label is not rendered in `client_context`.

The client shows the label after `source`, as the source line of the group on the speech bubble and in History. When the label is absent, the client shows `event_type` instead.

The bubble keeps the line to its own width and cuts the rest with an ellipsis, so the distinguishing words go first.

## Delivery

`delivery` names one of two delivery classes, `urgent` and `batched`; dropping is a producer-side rule, so a producer that wants a signal dropped does not send it.

### Urgent

An `urgent` group means the user should hear it without delay. It fires at once while the user is present and the pipeline is idle, and the proactive gap does not hold it.

Otherwise it waits in its own buffer. On the away-to-present or busy-to-idle edge, the buffered urgent groups fire together as one urgent catch-up turn.

Urgent groups never share a catch-up turn with `batched` groups. The drains below carry batched groups only, so a buffered urgent group keeps waiting for its own edge.

### Batched

A `batched` group always waits in the batch buffer. Groups that may leave go out alone at a lull, or 30 minutes after the first waiting group came, at the next moment a turn may start. They ride any turn that starts before that: a user message, a turn of her own, or a client-fired candidate that drains the buffer.

#### Lulls

A lull starts on one of three events:

- The user has been idle for 60 seconds while present.
- The user comes back after at least 5 minutes away.
- A Focus ends.

A change of the frontmost window is not a lull. An idle stretch gives one lull: more idle ticks in the same stretch start none.

At a lull, the deliverable groups fire together as one `signals.batch` turn when the user is present and no hold is on. The holds are a running turn, do-not-disturb, Step aside, the screen lock, and the proactive gap.

A lull that comes while a hold is on sends at the end of that hold only if the user is still in that lull or the 30 minutes are over. If the user left the lull before the hold ended, the groups stay buffered.

#### 30-minute bound

With no lull, the groups go out 30 minutes after the first waiting group came, at the next moment a turn may start. A bound that passes during a hold waits for the hold's end. A bound send that starts no turn (the hourly cap, a backend in the degraded state) goes again a minute later.

While the user is away or a hold is on, the groups wait. The end of either is followed by a lull or the bound.

### News timing

#### The question

While noticing takes over, each labelled `batched` group that arrives or changes state asks the decision model one question: whether the user must know this news now, stopping what they are doing. The question carries what yes and no mean. A group with no label is not asked and waits as batched.

What is sent:

- `message.from`: the envelope's `source`.
- `message.title`: the envelope's `label`.
- `message.times_same_notice_came_in_7_days`: how often that source and title came in the last seven local days, this occurrence excluded.
- `window_now`: the front app and title, omitted while the front app is an excluded app.
- `recent_conversation`: the last 10 chat lines while the conversation switch is on; absent while it is off.

The signal items are never sent.

#### Promotion

A `now` answer of 0.5 or more promotes the group. It stays in the batch buffer with its `occurred_at` and unchanged `delivery`, and leaves alone as a `signals.batch` turn from `urgent_signal_source` when the urgent rules allow: the urgent busy predicate, presence, and do-not-disturb.

It takes the urgent hourly limit and no gesture debounce, and its headline stays a plain signal count.

A group a Thread reaction holds waits for its release. An overflow group stays an overflow title. A refused push or a restored group keeps its promotion. Urgent catch-up and promoted groups never send one group twice.

A lower answer, no answer, or a failed request leaves the group to wait for a lull or the 30-minute bound. A failure is recorded in the decision health the speaking reasons share.

News has its own request in flight. Groups arriving during a request wait their turn, keeping only the newest state for each group, and one group's `occurred_at` is asked at most once.

Turning noticing off, pausing it, turning the conversation switch off, or deleting the activity record aborts the request. The queue is forgotten except when only the conversation switch changed.

#### Counts and logs

The count stores SHA-256 of the source and the normalised title for each new `occurred_at`, per local day for seven days. The title is trimmed, lower-cased, and has a leading `(n) ` removed. Only hashes and numbers are stored. The counts are cleared when noticing turns off and when the activity record is deleted.

Each answer logs `news_timing` with `probability` and `now`; the line holds no title and no source.

### Requested reminders

`interruption_level: "time-sensitive"` marks a reminder the user asked for, such as "remind me at 3". Use it for nothing else: a briefing, news, or a check-in the agent thought of carries no mark.

A marked group goes out whatever its `delivery`. A Focus, a Rest, an Active hours off span, the proactive gap and the hourly cap do not hold it, and it does not wait for the user to be present.

It waits in its own buffer in these cases:

- A call is in flight or speech plays. It leaves when the pipeline is idle.
- She has stepped aside, a presentation runs, or the screen is locked. It leaves on her return.
- The client could not start the turn. The next OS idle tick tries again.

All marked groups that wait go out as one `signals.time_sensitive` turn, and no other group or waiting line rides it. No drain takes them.

#### When it counts as said

A reminder is sent again until she says it, or until the backend answers with silence: an empty reply or `[SILENT]` ends it too.

Once her first words are out, it counts as said when:

- Stop, a user message or a step aside cuts the turn. On WebSocket a barge-in cuts it too; on Chat Completions the reply runs on, muted, and shows in the bubble.
- A Chat Completions reply goes quiet, or its stream ends without completing.
- A WebSocket turn fails after a render or `speech` frame with words.

It does not count as said when the connection breaks or the backend reports an error while a Chat Completions reply streams. She then says the whole reminder again, although the user may have heard its first sentences.

#### When the backend is unreachable

After a failed call the next attempt waits 30 seconds. The wait doubles with each further failure, up to 5 minutes, and any backend call that succeeds ends it. After the wait the reminder goes out at the next OS idle tick, when the pipeline goes idle, or together with a new reminder.

When other turns fail repeatedly, the client starts no turn of its own except a [Focus end](client-context.md#when-the-backend-is-unreachable) and a reminder.

A reminder's own failures do not count toward that, so a reminder the backend refuses keeps no other group and no cue from going out.

Only a failure starts the wait. A reminder that comes back for another reason goes out at the next edge.

A group that waits lives in memory only: quitting YUI loses it.

### Disabled signals

The **Signals from other programs** switch gates the groups of the HTTP routes and of Thread updates. A group a plugin's server sent is ungated: it arrives, buffers and leaves the same way whether the switch is on or off.

While signals are disabled, the client drops every gated group that arrives, and every gated group stays out of catch-ups, lull and bound sends, drains and restored turns. The next OS idle tick removes the gated groups already buffered.

A group a Thread reaction holds survives that removal, and leaves when its reaction fires or releases it while signals are enabled.

### Drains

The dispatcher drains the batch buffer in arrival order when a turn starts. At every free slot (no call in flight, no speech owed, do-not-disturb, Step aside and the screen lock all off), the drained groups ride the turn that slot starts, beside the self-started lines that waited for it.

With no line waiting, a free-slot edge sends nothing by itself. The signals source sends the groups alone as one `signals.batch` turn at a lull or the 30-minute bound, as [Batched](#batched) describes.

A user message drains the buffer too, and the groups ride the user's turn, do-not-disturb, Step aside and the screen lock included. During a Focus, and while the turn that closes one [waits to be sent again](client-context.md#when-the-backend-is-unreachable), a user message leaves the buffer as it is.

Two client-fired candidates also drain the buffer when they arise: a `proactive.tap_bored` turn and the `time_milestone.first_activity` turn. Each takes every pending batched group that no Thread reaction holds; a candidate that has to wait puts them back.

#### Held and gated groups

A lull send, a bound send and a drain carry only the groups that may leave: none that a Thread reaction holds, and no gated group while signals are disabled. Each removes only the groups it carried.

With the Thread reactions switch on, a Thread reaction holds every Thread turn group. The held groups stay out of every lull send, bound send and drain.

When a reaction finishes, every held, buffered group leaves together as one `signals.batch` turn; a turn the bus refuses leaves them held for the next reaction.

The five-group cap of the batch buffer can still push a held group out of the five groups with items, leaving it as an overflow title, and the switch going off releases every held group to normal delivery ([Threads](./threads.md#withdrawn-groups-and-reactions)).

### Groups that go back

Groups go back to the front of their buffers, and the next lull, bound or drain that serves the buffer delivers them, when:

- a candidate that carries groups has to wait
- a `signals.*` turn cannot go out now
- the user's message cancels the turn that carries them, except a requested reminder that [counts as said](#when-it-counts-as-said)
- do-not-disturb, Step aside or the screen lock turns on while the turn waits for the turn lock; a requested reminder goes back for Step aside and the screen lock only
- a guardrail debounce or a degraded backend drops the turn
- the bus refuses the push
- the call fails in transport or at the backend, except a requested reminder that counts as said

### Buffer and rate limits

The batch buffer keeps five groups with items. A newer group pushes the oldest out of those five. The pushed group loses its items and keeps its source and label, or its event type when it has no label, as one overflow title.

The overflow list keeps the 20 newest titles and counts the rest. It travels in the same turn as the groups with items. The urgent and requested reminder buffers each retain at most five groups and drop the oldest on overflow.

Urgent turns are capped by their own hourly rate limit, `rate_limit.urgent_max` (default 120), and they do not count toward the tier-2 cap. A requested reminder counts toward neither.

## From a plugin

During MCP `initialize`, the MCP host advertises `capabilities.extensions["io.github.yw0nam.yui/signals"] = {"version": 1}`. `version` is the breaking wire version (additive changes keep `1`). An MCP server shared across hosts checks this capability on each connection; a v1-only server sends signal notifications after `notifications/initialized` only when the advertised version is `1`, and otherwise sends none while continuing to serve ordinary tools.

A YUI-hosted MCP server sends a signal group as the notification `notifications/io.github.yw0nam.yui/signals`. Its `params` is the `POST /signals` body, a `signals` array and an `envelope`, and the MCP host applies the same checks: `signals` is an array, the envelope is present and not null, and each item is at most 16 KiB.

The host stamps the payload with server time and the plugin's id, then emits it to `main` the way the bare route does. It works with any ingress port and with the ingress off. The 64 KiB body limit is HTTP-only.

A refused notification whose `params` is absent, `null`, or an object is one `signals refused: <reason>` line in the plugin log; scalar or array `params` are refused while the frame is decoded and leave no line.

A notification sent before the handshake completes, or after the plugin is turned off, is dropped without a line. **Signals from other programs** does not gate the group ([Disabled signals](#disabled-signals)).

### Update a sent group

A plugin whose news went out of date sends `notifications/io.github.yw0nam.yui/signals/updated`, for example when the user answered an approval at the terminal. Its `params` has the shape of the signals notification and passes the same checks. `envelope.event_id` names a group the same plugin sent before, and `signals` holds the items that remain; an empty array takes the group back.

The client changes the group where it still holds it: in a buffer, and as a chip. A group the client no longer holds is left alone. An update never starts a turn and never adds a chip.

An update never makes a group more urgent than it was sent. An `urgent` group updated to `batched` moves to the batched ones; a `batched` group stays `batched`. The group keeps the `interruption_level` it was first sent with, so an update neither makes nor ends a [requested reminder](#requested-reminders).

When the backend call that carried the group fails and the group returns to its buffer, it returns in its updated state, or not at all when it was taken back. The client remembers the last 20 updates for this; an older one is lost, and the group returns as it was sent.

There is no HTTP form. A client that does not know the method ignores it, so a producer sends an update without checking for it.

The client handles each notification on its own, so two sent back to back can arrive in either order. An update that arrives before its group changes nothing.

## Relations

`GET /relations` and `GET /presets/<id>/relations` return the character's relation store: the relation the backend has rated toward the user and toward each other preset (`docs/reference/client-tools.md` § `rate_relation`). `PUT` on the same path replaces the whole store. An external engine that keeps its own relationship record writes the store this way.

```json
{
  "user": { "value": 5, "updated_at": 1787449000000,
            "log": [{ "at": 1787449000000, "delta": 2, "why": "asked how my day was before the bug" }] },
  "aaaa0001": { "value": -6, "updated_at": 1787430000000, "log": [],
                "note": "trusts the work, doubts the promises" }
}
```

### Store shape

One key per target: `user`, or another preset's id.

| Field | Valid value |
|---|---|
| `value` | Integer from -20 to 20 |
| `updated_at` | The epoch milliseconds of the last change |
| `log` | The last changes, newest first, at most 20, each `{at, delta, why}` with `delta` an integer from -40 to 40 other than 0 and `why` a string of at most 80 characters |
| `note` | Optional: an external engine's own summary of the relation, at most 200 characters |

A value the user sets by hand in the settings window logs one change with the full jump and the `why` `set by the user`.

The client never writes the `note`, and it renders the note on the `relation:` line after the attitude.

### Writes

A `PUT` body that is not an object, has a key that is neither `user` nor an existing preset id, or breaks any range receives HTTP 400 and leaves the store unchanged; a valid body answers 200 with the stored body.

A key for the window's own preset id is accepted, stored, and never rendered.

A method other than `GET` or `PUT` receives 405.

The window renders the relation on its next turn, and its preset row shows it at once.

The daily cap applies to the tool only. A `PUT` stores exactly what it sends.

## Preset switch

The bare routes belong to `main`: a group that arrives on `/signals` after the user switches presets becomes a turn of the newly active preset's backend, whichever backend the producer had in mind.

A route under `/presets/<id>/` belongs to that preset's window: its group becomes a turn of that preset's backend, which stays bound to `<id>` across a switch of the active preset.

Each pet window holds its own buffers, so a switch, which reloads `main`, drops every group still buffered there and leaves a bound window's buffers untouched.

## Validation

The HTTP ingress requires `POST /signals`, valid JSON, a `signals` array, and an `envelope`.

### Refusals

A request with another method on `/signals` or `/presets/<id>/signals` receives HTTP 405, and invalid JSON, a missing `signals` array, or an absent or null `envelope` receives HTTP 400.

A request under `/presets/` whose id no preset has, or whose path after the id is none of the routes above, receives HTTP 404. An unknown path under `/avatar/` receives HTTP 404; any other unknown bare path receives HTTP 400.

A request for a preset id that exists while its pet window is not open receives HTTP 503; it is never passed to `main`.

Threads accept only PUT on `/threads/<id>`; a wrong method receives 405. Invalid or missing Thread ids, any other path under `/threads`, and any preset-prefixed Threads path receive 404. Field validation receives 400; the [Threads reference](./threads.md) defines the fields.

### What 200 means

HTTP 200 means the ingress accepted the wire shape and attempted to emit the batch to its target window. It does not confirm receipt or delivery.

The envelope is forwarded unchanged and stamped with server time.

::: warning
A 200 answers the wire shape only. The batch can still lose a group after it: an invalid envelope is dropped as a whole, and one warning records the item count.
:::

### Dropped envelopes

A group whose envelope is not an object or fails the field rules is dropped as a whole and one warning is logged with the item count. While signals are disabled, the source drops incoming gated batches before envelope validation and logs no envelope warning; a plugin's batch is validated as usual.

### Size limits

A request with any signal item whose JSON serialization exceeds 16 KiB receives HTTP 400; no item of that request is delivered. A request body over 64 KiB receives HTTP 400.

### Connection limits

These limits apply to every ingress route.

- Request headers must finish within 5 seconds, or the connection closes.
- The entire body must arrive within 10 seconds. An unreadable, stalled, or oversized body receives HTTP 400.
- Host and Origin checks run before body reads and before `100 Continue`.

At most 64 connections are open at once. Additional connections close before parsing. Each connection serves one request; keep-alive is disabled.
