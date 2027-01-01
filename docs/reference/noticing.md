---
description: "How noticing works in YUI: the moments, the speaking reasons, the decision model and what is sent."
---

# Noticing

Noticing lets her speak first when what you are working on meets one of her speaking reasons. It is off by default. The code is in `src/features/noticing/`, with the provider requests in `src/io/decision/`.

The client never writes her words. It asks a decision model whether each enabled speaking reason applies to the current state, and how sure it is. The picked reason becomes a `noticed` trigger, and the backend writes the line.

```mermaid
flowchart TB
  moment["A moment"]
  takes{"Noticing takes over"}
  can{"A turn could start"}
  wait["Keep one pending moment"]
  ask["Ask the decision model"]
  bar{"A reason reaches its bar"}
  timing{"The reason's timing"}
  push["proactive.noticed: the backend writes the line"]
  hold["Hold a break reason"]
  lull{"A lull begins"}
  none["No turn"]

  moment --> takes
  takes -->|"no"| none
  takes -->|"yes"| can
  can -->|"no"| wait
  wait -->|"checked at each tick"| can
  can -->|"yes"| ask
  ask --> bar
  bar -->|"no"| none
  bar -->|"yes"| timing
  timing -->|"urgent or now"| push
  timing -->|"break"| hold
  hold -->|"at a lull"| push
  hold -->|"break wait (30 min default)"| none
```

## Moments

A moment is a change that may ask the model.

| Moment | Happens when |
| --- | --- |
| `settle` | The front app and title have not changed for the settle time (20 seconds by default), while you are present |
| `came_back` | You are present again after at least the away time (5 minutes by default) away |

A due idle cue is not a moment: it asks one question of its own, below. You are present when the idle time is at or below the presence setting.

Only a `settle` moment can send a picture of the front window. A `came_back` moment never does. The away time governs `came_back`; the shared lull below keeps its own 60 seconds and 5 minutes.

## When the model is asked

- Noticing takes over when `noticingTakesOver` is true: noticing is active, decision health allows asking (`mayAsk`), her agent is connected, and at least one speaking reason is enabled and not resting today. The source and the Settings screen row read it.
- It is active when the switch is on, not paused, and the chosen provider's key is accepted.
- The model is asked only when the dispatcher could start a turn at that moment: a free slot, no Focus end or retry ahead, not degraded, and no hold.
- Moments and idle cues have a slot each: neither replaces or clears the other. When both can go, the window moment goes first and the cue after it.
- While the proactive gap runs, only urgent rows are asked. With none askable, nothing is read and no request is sent.
- An urgent-only moment is not spent: when the gap ends, the other rows are asked about it if the same app and title are still in front. Urgent rows are asked once per moment.
- The check runs before the request, after the answer, when a break reason is released, and right before a waiting reason is sent.
- A moment or cue that meets a hold waits in its slot, and it is asked again later.
- One request is in flight per character. Pausing, turning off, the conversation switch turning off, or an excluded app in front stops it.
- With no agent connected, nothing is asked and noticing does not take over.

### A due idle cue

With noticing active, a due idle cue asks one question of its own instead of the reasons: `Would a word from her be welcome now?`

- The question is asked only while the character's own idle-cue switch is on, and while noticing is active, the agent is connected, and the health allows asking. It is asked even with no enabled reason.
- A `0.75` or higher answer sends that very cue as `proactive.<id>` with the time of the answer.
- A lower answer, a missing answer or a failure sends nothing; the cue waits for its next period.
- The due cue travels with the question.

## What is sent

Each request carries the state:

- The local time and weekday.
- The current window: app and title.
- With the window-picture switch on, a JPEG picture of the front window, long edge up to 768 px, captured at 1280 px. After the model reads it and a picked reason is sent at once, her agent's turn gets the 1280 px copy.
- Up to 20 windows of the last 30 minutes, each with its minutes ago.
- Up to 5 similar windows from earlier days, each with its day.
- Up to 10 waiting Thread titles, only those she has not spoken about in a `missed` turn.
- The character's card text, cut at 1,000 characters. Only its system part is sent. It holds your name where the card uses it.
- `worked_over_three_hours_without_a_break` (`worked_minutes` at least 180), `past_midnight` (local hour 0 to 4), and `same_window_seen_on_five_or_more_days` (`days_seen` at least 5). The record answers `worked_minutes` and `days_seen` in [`activity_facts`](activity-record.md#facts).
- While the conversation switch (`privacy.noticing.send_conversation`) is on, `recent_conversation`: the last 10 messages of the current session, oldest first. Each is `user: <text>` or `<her name>: <text>`, cut at 500 characters.
- The chat history is read when each request is built. While the switch is off, the `recent_conversation` key is absent from reason, idle-cue and news requests.

### The window picture

A picture the model read holds the same app and normalised title out of later asks for its picture interval, 3 minutes by default. Each character counts its own wait.

A pause does not reset it, and a failed request does not start it. The kept picture lives in memory only; switching off or pausing drops it, and a delete forgets it.

### The questions

Each enabled, unrested reason asks one noul question: `Does the following describe the user's situation now? <applies>` and, when `skips` is not blank, `Is the following true? <skips>`. Each goes out as `{ type: "noul", instructions }`.

### News timing

While noticing takes over, a labelled batched signal group asks whether the user must know this news now. A `now` answer of 0.5 or more promotes the group; a lower answer or a failure leaves it to wait. The question, what is sent, counts and logs are in [Signals ingress](signals-ingress.md#news-timing).

`recent_conversation` in this request follows the same conversation switch and is absent while it is off.

A promoted group leaves as `signals.batch` from `urgent_signal_source` under the urgent hourly limit, with no debounce shared with her gestures and a plain signal headline. Turning noticing off, pausing it, or no longer taking over drops the promotion of groups that have not left, so they wait for the lull.

A change of provider, key or address aborts and forgets the request in flight. Its old failure is never written to the new connection's health.

### What is not sent

Not sent: excluded apps, which the record never returns. The key goes only in the request header, and no log line holds it or the conversation.

No picture goes to her agent for a `came_back` moment, for a reason held for a lull, or for a noticed trigger that rides on another turn. The picture is never written to disk, the turn records or the context history.

Each open character asks on its own, with its own card and reasons, so the same windows can be sent once per character.

The Caution row in Settings, "App names and window and message titles are sent to {company}", tells this to the user; the recent-chat and title-less variants name their difference. Each line has its source:

| Line | Source |
| --- | --- |
| When she asks | `onTick` in `noticing-source.ts`, the due idle cue in `idle-cue.ts`, and the news timing in `wire-news.ts` |
| What is sent | `buildDecisionState` in `decision-state.ts`, `conversation.ts`, `waiting-threads.ts`, `activity_facts` in `store.rs`, the card from `wire-noticing.ts`, and the news timing state in `news-timing.ts` |
| What is not sent | `keepIncluded` in `exclude.ts` with `is_excluded_name` in `excluded_apps.rs`, and `conversation.ts` while its switch is off |
| On this computer | `src-tauri/src/activity_record/`, encrypted and pruned after 14 days |
| To your agent | `noticedOf` in `context-builder.ts`, and the agent's own search of the record |
| Window picture | `window-picture.ts` captures and keeps it, `decision-asking.ts` sends the small copy, and `getScreenshot` in `wire-dispatcher.ts` gives her agent the large one |

The connected agent also receives titles. When a reason is picked, its turn carries the app and title of the current window and, when there is one, of an earlier window from a past day.

## Providers

Each provider's key is kept unencrypted in the app's local storage on this computer, not in the OS keychain.

Only Alibaba Cloud takes an address.

| Provider | Address | Request |
| --- | --- | --- |
| Google | Not used | `POST https://generativelanguage.googleapis.com/v1beta/decisions`, header `x-goog-api-key`, `input` is the state as JSON text, or a text block and an image block with a picture, `questions` are noul questions, at most 1,000 a request |
| Alibaba Cloud | An `https` address with a host under `.maas.aliyuncs.com`, no user information | `POST` to the address origin plus `/compatible-mode/v1/systemone`, `Authorization: Bearer`, `state` is the object, with top-level `image: { data_base64 }` holding the raw base64 when a picture rides it, `questions` are noul questions, at most 16 a request |

An Alibaba address that fails that rule is refused without a request. A key with non-printable characters is refused the same way.

With a picture, Alibaba sends one request holding the first 16 questions that need it and the image; every other question, including each when-not question, goes in text-only requests. Google splits as without a picture and puts the image on the first request.

`imageRead` is set only when the request with the picture answered. More questions than one request takes go out in parallel requests under one deadline; their answers and tokens are summed, and when some fail the others count.

When all fail, the first failure is returned. When the request with the picture is `unreachable`, its questions are asked once more without the picture, within the same deadline; `imageRead` stays unset. If those questions stay unanswered, the call returns that failure, even when other parts answered. `refused` and `used_up` are not asked again.

## Deciding

- Each call has its response limit, 8 seconds by default. Redirects are refused. A call retries only a picture request that fails as unreachable: its questions are asked once more without the picture, within the same deadline.
- An answer is read from `answers.<id>.noul`, a number from 0 to 1. A missing answer or a value outside that range is left out.
- A row counts when its applies answer reaches its readiness bar: `low` 0.90, `normal` 0.75, `high` 0.60. A skip answer of 0.5 or more drops the row, and a missing answer to either question drops it.
- Of the rows that count, an urgent row goes first, then the one with the highest probability above its bar; a tie goes to list order.
- After the answer the source reads the rows again and drops one that is gone, turned off or edited since. It drops the answer when the front window is another app than the one asked about.
- Recent and similar entries, and a picked or held reason's window and `earlier` window, are checked against the excluded apps again right before the request and before the reason goes out.

### No repeat

A row and one matter are asked and fired once a local day. The matter is the row itself for a `break` row, and the app plus the title under the record's normaliser (leading `(n) ` off, trimmed, lower case, other digits kept) for the others.

The pair is noted when its turn ended ok, spoken or silent. It lives in memory and is cleared by a record delete.

For `missed`, the state lists only waiting Threads she has not spoken about in a `missed` turn. With none the row is not asked.

A Thread counts as spoken about only when the turn spoke text, by its id and its last change. A newer message brings it up again.

A waiting Thread with an unsent signal group is left out, since news timing tells it.

### Timing and holds

- **Urgent** (`timing: "urgent"`): the `noticed_urgent` family. It is not paced by the proactive gap, is held by do-not-disturb and a Focus, waits for presence, and is dispatched directly like urgent signals rather than waiting in the list. It is dropped with a `reason_ended` line when it cannot start at once.
- Only the user sets an urgent timing. An agent write keeps a row urgent only on the same id, with `applies`, `skips` and `readiness` unchanged, and does not switch it on.
- **Now** (`timing: "now"`): pushed after the answer as `proactive.noticed`. The `noticed` family is paced, holds in do-not-disturb, and waits for presence.
- **At a lull** (`timing: "break"`): held until a lull from the shared `lull` (60 seconds idle while present, a return after 5 minutes away, or a Focus end; an app change is not a lull). It is dropped after its break wait, 30 minutes by default.
- **Rest** (`rest_until`): a row with a `rest_until` after today is not asked, and `reason_rested { reason }` is logged once a local day. A `rest_until` of today or earlier is dropped when the list is read.
- **Before a held reason goes out**: its row is on and unedited, its app and `earlier` app are not excluded, and a turn may start.

#### Releasing and spending

- A held reason is also dropped when its row is gone or edited, its window or `earlier` app is excluded (`excluded`), another picked reason replaces it, the record is deleted, or noticing turns off or pauses. A waiting reason is withdrawn when noticing turns off or pauses, its app is excluded, or it may no longer be sent.
- A one-use row (`once`) is spent when its turn speaks, not when it is picked.

## The trigger

The trigger headline names the reason, its `does` text when not blank, then the current window and, when one applies, the earlier window with its day:

```
trigger: noticed; <label>: <applies>; does: <does>; now: "<app>" — "<title>"; earlier: "<app>" — "<title>" (<day>)
```

The bubble's trigger line is the reason's label. The fields are in [Client context](client-context.md).

## While noticing takes over

Noticing takes over only while it can ask. These sources change:

- **Screen changes.** The screen source is off while the model decides that family (`decidedByModel`).
- **Idle cues.** A due idle cue asks the one welcome question described above while the character's own idle-cue switch is on. With that switch off, nothing fires.
- **Other producers.** Their labelled batched groups ask the news timing question before they go out.

While the key is refused or the quota is used up, noticing does not take over. The sources above work as usual.

## Failures and asking again

- **Refused** (401 or 403 from Google, `API_KEY_INVALID`, or 401 from Alibaba). No asks until the connection changes. A change of provider, key or address resets it, and so does a key check that succeeds.
- **Quota used up, with a reset time** (Google's per-day quota). Asks again after midnight Pacific.
- **Quota used up, with no reset time** (Alibaba `insufficient_quota`). Stamped when recorded; stays used up until a check succeeds, the provider, key or address changes, or the next local day begins.
- **Unreachable.** Timeouts, other errors, and answers that cannot be read. A picture request that fails this way asks its questions once more without the picture, within the same deadline, and the call fails if they stay unanswered. Asks again at the next moment.
- A good answer clears the state.

## The notebook above her head

While noticing is on, the status label of every character window shows a notebook. It tells whether noticing remembers, is paused, or needs a look, and a press opens its menu.

Its picks act for every window: Pause and the left-out app go through the settings stores, and a delete goes through the activity record.

The failures above show there with their fix. So do a key not checked since it changed, and window titles that macOS blocks. No row holds the key or its address.

## Log lines

- `decision`, one per answer. Fields: `moment`, `reason` (a reason id, `welcome` for a sent idle cue, or `none`), `probability`, `tokens`, `ms` and `asked`. An idle cue under 0.75 logs `none`; a failed call logs `kind` with probability 0 and tokens 0.
- When speaking reasons were asked and none is picked, `decision` also has `closest_reason` and `closest_probability`: the row whose applies answer is highest relative to its readiness bar (answer minus bar), even if its skips answer ruled it out, and that answer. `closest_skips` is its skips answer, if any. With no applies answer, all three are absent.
- `reason_ended`, for each reason of a trigger that noticing made. Fields: `reason` and `outcome`, which is `spoken` or `silent`. A dropped reason logs `outcome: "dropped"` and `why`, one of `waited too long`, `row gone`, `excluded`, `replaced`, `deleted` or `cannot start at once`.
- `reason_rested`, once a local day when a resting row is left out. Field: `reason`.
- `news_timing`, one per news timing answer. Fields: `probability` and `now`.
- `decision_call`, from the client: `provider`, `outcome`, `status`, `tokens` and `ms`.
- `decision_failed`, when asking throws: `error` and `moment`.
- `window_picture`, one per picture attempt. Fields: `taken`, and `reason` when not taken: `recent`, `another_window`, `encode_failed`, `capture_failed`, or the capture failure reason. It holds no app, title or image.
- `delete_incomplete`, from the notebook's menu when not everything was deleted: `span`, which is `hour` or `all`.

### Levels and what the lines hold

These lines are written at `warn`, and a successful `decision_call` at `info`. Release builds keep only `warn` and above, which hold the week of use.

No line holds a key, conversation text, a window title, a picture or a body. The stored context and the turn records also leave out window titles, the noticed windows and image pixels.

## Settings

**Remembers what I'm doing** and **Why {name} speaks up** on **Talk first** hold the **Remember open apps and windows** switch, provider, key, excluded apps, deletes, **Send recent chat too**, **Send a picture of the window you're using** and reasons. Turning remembering on also resumes when paused.

The five editable times (picture interval, settle time, away time, break wait and response timeout) are changed under **Remembers what I'm doing › Timing** on **Talk first**.

While noticing takes over, the rows of the sources it replaces say so and are locked. The stored rows are in [Configuration](configuration.md#noticing).
