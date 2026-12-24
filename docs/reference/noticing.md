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
  still{"A turn could still start"}
  timing{"The reason's timing"}
  hold["Hold until a lull"]
  lull{"Lull within 10 minutes"}
  free{"A turn could start"}
  push["proactive.noticed: the backend writes the line"]
  none["No turn"]

  moment --> takes
  takes -->|"no"| none
  takes -->|"yes"| can
  can -->|"no"| wait
  wait -->|"checked at each tick"| can
  can -->|"yes"| ask
  ask --> bar
  bar -->|"no"| none
  bar -->|"yes"| still
  still -->|"no"| wait
  still -->|"yes"| timing
  timing -->|"at once"| push
  timing -->|"at a lull"| hold
  hold --> lull
  lull -->|"no"| none
  lull -->|"yes"| free
  free -->|"yes"| push
  free -->|"no"| wait
```

## Moments

A moment is a change that may ask the model. There are four.

| Moment | Happens when |
| --- | --- |
| `settle` | The front app and title have not changed for 20 seconds, while you are present |
| `came_back` | You are present again after at least 5 minutes away |
| `news` | A Thread group becomes deliverable while noticing takes over |
| `quiet` | A due idle cue, while noticing takes over and `character.speaks_when_quiet` is on |

You are present when the idle time is at or below the presence setting.

## When the model is asked

- Noticing takes over when it is on, not paused, the chosen provider's key is accepted, and the health allows asking.
- The model is asked only when the dispatcher could start a turn at that moment. That is a free slot, no Focus end or retry ahead, not degraded, and no hold.
- The check runs before the request, after the answer, and when a held break reason is released.
- A moment that meets a hold waits as one pending flag, and it is asked again later.
- One request is in flight per character. Pausing, turning off, or an excluded app in front stops it.
- With no enabled reason, there is no request.

## What is sent

Each request carries the state:

- The local time and weekday.
- The current window: app and title.
- Up to 20 windows of the last 30 minutes, each with its minutes ago.
- Up to 5 similar windows from earlier days, each with its day.
- Up to 10 waiting Thread titles.
- The character's card text, cut at 1,000 characters. Only its system part is sent. It holds your name where the card uses it.
- `worked_over_three_hours_without_a_break` (`worked_minutes` at least 180), `past_midnight` (local hour 0 to 4), and `same_window_seen_on_five_or_more_days` (`days_seen` at least 5). The record answers `worked_minutes` and `days_seen` in [`activity_facts`](activity-record.md#facts).

The questions are one noul question per enabled reason: `Does the following describe the user's situation now? <applies>` and, when `skips` is not blank, `Is the following true? <skips>`. Each goes out as `{ type: "noul", instructions }`.

Not sent: excluded apps, which the record never returns, and the conversation. The key goes only in the request header, and no log line holds it.

Each open character asks on its own, with its own card and reasons, so the same windows can be sent once per character. Only the main character sends Thread titles and has `news` moments.

The statement in Settings, "Caution · Some information goes to {company}", tells this to the user. Each line has its source:

| Line | Source |
| --- | --- |
| When she asks | `onTick`, `news` and `quiet` in `noticing-source.ts` |
| What is sent | `buildDecisionState` in `decision-state.ts`, `waiting-threads.ts`, `activity_facts` in `store.rs`, and the card's system part from `wire-noticing.ts` |
| What is not sent | `excludedFront` in `noticing-source.ts` with `is_excluded` in `activity_record/store.rs` |
| On this computer | `src-tauri/src/activity_record/`, encrypted and pruned after 14 days |
| To your agent | `noticedOf` in `context-builder.ts`, and the agent's own search of the record |

The connected agent also receives titles. When a reason is picked, its turn carries the app and title of the current window and, when there is one, of an earlier window from a past day.

## Providers

Each provider's key is kept unencrypted in the app's local storage on this computer, not in the OS keychain.

Only Alibaba Cloud takes an address.

| Provider | Address | Request |
| --- | --- | --- |
| Google | Not used | `POST https://generativelanguage.googleapis.com/v1beta/decisions`, header `x-goog-api-key`, `input` is the state as JSON text, `questions` are noul questions, at most 1,000 a request |
| Alibaba Cloud | An `https` address with a host under `.maas.aliyuncs.com`, no user information | `POST` to the address origin plus `/compatible-mode/v1/systemone`, `Authorization: Bearer`, `state` is the object, `questions` are noul questions, at most 16 a request |

An Alibaba address that fails that rule is refused without a request. A key with non-printable characters is refused the same way.

More questions than one request takes go out in parallel requests under one deadline. Their answers and tokens are summed; when some fail the others count, and when all fail the first failure is returned.

## Deciding

- Each request has an 8-second limit and no retry. Redirects are refused.
- An answer is read from `answers.<id>.noul`, a number from 0 to 1. A missing answer or a value outside that range is left out.
- A row counts when its applies answer reaches its readiness bar: `low` 0.90, `normal` 0.75, `high` 0.60. A skip answer of 0.5 or more drops the row, and a missing answer to either question drops it. Of the rows left, the one with the highest probability above its bar wins; a tie goes to list order.
- After the answer the source reads the rows again and drops one that is gone, turned off or edited since. It drops the answer when the front window is another app than the one asked about.
- A reason at once goes to the bus right away as `proactive.noticed`.

### At once and at a lull

- **At once** (`timing: "now"`) is pushed right after the answer. The `noticed` family is paced, holds in do-not-disturb, and waits for presence.
- **At a lull** (`timing: "break"`) is held. It is released when you have been idle for 60 seconds while present, or when the front app changes.
- A held reason is dropped after 10 minutes. Any other picked reason replaces it. It is also dropped when its row is gone or disabled, when the record is deleted, and when noticing is turned off or paused.
- A one-use row (`once`) is spent when its turn speaks, not when it is picked.

## The trigger

The trigger headline names the reason, then the current window and, when one applies, the earlier window with its day:

```
trigger: noticed; <label>: <applies>; now: <app> — "<title>"; earlier: <app> — "<title>" (<day>)
```

The bubble's trigger line is the reason's label. The fields are in [Client context](client-context.md).

## While noticing takes over

Noticing takes over only while it can ask. These sources change:

- **Screen changes.** The screen source is off.
- **Idle cues.** A due idle cue goes to noticing as a `quiet` moment. With `character.speaks_when_quiet` off, nothing fires. This holds with the **Quiet for a while** switch off too, since that row is locked meanwhile.
- **Thread groups.** A batched Thread group never leaves alone on the batch timer or the free-slot edge. A Thread group that becomes deliverable is a `news` moment.
- **Other producers.** Their batched groups go out as usual.

While the key is refused or the quota is used up, noticing does not take over. The sources above work as usual.

## Failures and asking again

- **Refused** (401 or 403 from Google, `API_KEY_INVALID`, or 401 from Alibaba). No asks until the connection changes. A change of key, address or provider resets it, and so does a key check that succeeds.
- **Quota used up, with a reset time** (Google's per-day quota). Asks again after midnight Pacific.
- **Quota used up, with no reset time** (Alibaba `insufficient_quota`). Asks again after one hour.
- **Unreachable.** Timeouts, other errors, and answers that cannot be read. Asks again at the next moment.
- A good answer clears the state.

## The notebook above her head

While noticing is on, the status label of every character window shows a notebook. It tells whether noticing remembers, is paused, or needs a look, and a press opens its menu.

Its picks act for every window: Pause and the left-out app go through the settings stores, and a delete goes through the activity record.

The failures above show there with their fix. So do a key not checked since it changed, and window titles that macOS blocks. No row holds the key or its address.

## Log lines

- `decision`, one per answer. Fields: `moment`, `reason` (a reason id, or `none`), `probability`, `tokens`, `ms` and `asked` (the number of questions asked). A failed call logs `kind` with probability 0 and tokens 0.
- `reason_ended`, for each reason of a trigger that noticing made. Fields: `reason` and `outcome`, which is `spoken` or `silent`. A dropped reason logs `outcome: "dropped"` and `why`, one of `after 10 minutes`, `row gone`, `replaced` or `deleted`.
- `decision_call`, from the client: `provider`, `outcome`, `status`, `tokens` and `ms`.

- `delete_incomplete`, from the notebook's menu when not everything was deleted: `span`, which is `hour` or `all`.

No line holds a key, a window title or a body. The stored context and the turn records also leave out window titles and the noticed windows.

## Settings

**Remembers and speaks first** and **Why {name} speaks up** on **Talk first** hold the switch, the provider with its key, the excluded apps, the deletes and the reasons. While noticing takes over, the rows of the sources it replaces say so and are locked. The stored rows are in [Configuration](configuration.md#noticing).
