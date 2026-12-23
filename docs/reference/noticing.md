# Noticing

Noticing lets her speak first when what you are working on meets one of her speaking reasons. It is off by default.

The client never writes her words. It asks a decision model one choice question about the current state. The model answers with a reason or with none, and with a probability. The picked reason becomes a `noticed` trigger, and the backend writes the line.

```mermaid
flowchart TB
  tick["OS idle tick, every 5 s"]
  moment{"A moment: settled window, came back, news, or due idle cue"}
  takes{"Noticing takes over: on, not paused, key accepted, health allows"}
  can{"The dispatcher could start a turn at that moment"}
  ask["Ask the decision model: one choice question"]
  bar{"Probability reaches the reason's bar"}
  timing{"Timing: at once or at a break"}
  push["Push proactive.noticed"]
  hold["Hold the reason until a break"]
  turn["Dispatcher turn, backend writes the line"]
  none["No turn"]

  tick --> moment
  moment -->|"yes"| takes
  moment -->|"no"| tick
  takes -->|"yes"| can
  takes -->|"no"| tick
  can -->|"yes"| ask
  can -->|"no, pending"| moment
  ask --> bar
  bar -->|"yes"| timing
  bar -->|"no, or none"| none
  timing -->|"at once"| push
  timing -->|"at a break"| hold
  hold -->|"idle 60 s or app changes"| push
  push --> turn
```

## Moments

A moment is a change that may ask the model. There are four.

| Moment | Happens when | Source |
| --- | --- | --- |
| `settle` | The front app and title have not changed for 20 seconds, while you are present | `features/noticing/dispatcher/moments.ts:13`, `:19-41`, `noticing-source.ts:377-378` |
| `came_back` | You are present again after at least 5 minutes away | `moments.ts:14`, `:44-70`, `noticing-source.ts:373`, `:380` |
| `news` | A Thread group becomes deliverable while noticing takes over | `signals-source.ts:279-296`, `wire-sources.ts:151-153` |
| `quiet` | A due idle cue, while noticing takes over and `character.speaks_when_quiet` is on | `proactive-source.ts:73-76`, `noticing-source.ts:402-404` |

You are present when the idle time is at or below the presence setting (`noticing-source.ts:372`, `wire-noticing.ts:88`).

## When the model is asked

- Noticing takes over when it is on, not paused, the chosen provider's key is accepted, and the health allows asking (`noticing-source.ts:154-158`).
- The model is asked only when the dispatcher could start a turn at that moment. That is a free slot, no Focus end or retry ahead, not degraded, and no hold (`dispatcher.ts:782-785`, `dispatcher.ts:573-577`, `core/admission.ts:36-52`).
- The check runs before the request, after the answer, and when a held break reason is released (`noticing-source.ts:252`, `:279`, `:330`, `:225`).
- A moment that meets a hold waits as one pending flag, and it is asked again later (`noticing-source.ts:250-255`, `:280`).
- One request is in flight per character. Pausing, turning off, or an excluded app in front stops it (`noticing-source.ts:245`, `:265-266`, `:161-173`, `:417-420`).
- With no enabled reason, there is no request (`noticing-source.ts:276`, `decision-client.ts:68-71`).

## What is sent

The state, built in `decision-state.ts`:

- The local time and weekday.
- The current window: app and title.
- Up to 20 windows of the last 30 minutes, each with its minutes ago (`decision-state.ts:6-8`, `:56`, `:62-65`).
- Up to 5 similar windows from earlier days, each with its day (`decision-state.ts:9`, `:66-69`).
- Up to 10 waiting Thread titles (`decision-state.ts:10`, `:70`).
- The character's card text, cut at 1,000 characters. Only its system part is sent (`decision-state.ts:6`, `:71`, `wire-noticing.ts:92`).
- Her last 5 lines from noticing, each with its reason and minutes ago (`decision-state.ts:11`, `:72-76`).
- The last 10 conversation messages, only when `privacy.noticing.send_conversation` is on (`decision-state.ts:12`, `:77-84`, `noticing-source.ts:297`).

The options are the enabled reasons. Each option text is its `applies`, followed by `Not when:` and its `skips` when that is not empty (`noticing-source.ts:284-288`). The model also gets `z_none`, with a fixed criterion (`decision-client.ts:23-24`, `:77-80`).

Not sent: excluded apps, which the record never returns (`store.rs:150-166`). The key goes only in the request header, and no log line holds it (`decision-client.ts:48-62`).

## Providers

The address field fits only one provider.

| Provider | Address | Request | Source |
| --- | --- | --- | --- |
| Google | Not used | `POST https://generativelanguage.googleapis.com/v1beta/decisions`, header `x-goog-api-key`, `input` is the state as JSON text | `io/decision/google.ts:10-11`, `:36-52` |
| Alibaba Cloud | An `https` address with a host under `.maas.aliyuncs.com`, no user information | `POST` to the address origin plus `/compatible-mode/v1/systemone`, `Authorization: Bearer`, `state` is the object | `io/decision/alibaba.ts:11-29`, `:36-55` |

An Alibaba address that fails that rule is refused without a request (`alibaba.ts:32-34`, `decision-client.ts:73-76`). A key with non-printable characters is refused the same way (`decision-client.ts:22`, `:73`).

## Deciding

- Each request has an 8-second limit and no retry. Redirects are refused (`decision-client.ts:20-21`, `:86-96`, `io/http/no-redirect.ts`).
- The answer names a choice and probabilities. A choice outside the options counts as `z_none` (`decision-provider-adapter.ts:53-80`).
- The bar depends on the reason's readiness: `low` 0.90, `normal` 0.75, `high` 0.60 (`noticing-source.ts:32-37`). The bar is checked against the probability of the chosen option (`noticing-source.ts:203-213`).
- A reason at once goes to the bus right away as `proactive.noticed` (`noticing-source.ts:182-201`, `:347-348`).

### At once and at a break

- **At once** (`timing: "now"`) is pushed right after the answer (`noticing-source.ts:335`, `:347-348`). The `noticed` family is paced, holds in do-not-disturb, and waits for presence (`dispatcher/core/trigger-family.ts:200-206`).
- **At a break** (`timing: "break"`) is held. It is released when you have been idle for 60 seconds while present, or when the front app changes (`noticing-source.ts:218-239`, `moments.ts:15`).
- A held reason is dropped after 10 minutes (`moments.ts:16`, `noticing-source.ts:243`). A later break reason replaces it (`noticing-source.ts:336-337`). It is also dropped when its row is gone or disabled (`noticing-source.ts:230-233`), or when the record is deleted (`noticing-source.ts:450-452`).
- A one-use row (`once`) is spent when its turn speaks, not when it is picked (`noticing-source.ts:439-448`, `speaking-reasons-settings.ts:257-263`).

"At a break" is not the Focus break in the project glossary (`GLOSSARY.md`).

## The trigger

The `noticed` family is paced, holds in do-not-disturb, waits for presence, and has no expiry (`dispatcher/core/trigger-family.ts:200-206`, `:220`).

The trigger headline names the reason, then the current window and, when one applies, the earlier window with its day:

```
trigger: noticed; <label>: <applies>; current: <app> — "<title>"; earlier: <app> — "<title>" (<day>)
```

The bubble's trigger line is the reason's label (`dispatcher/turn/trigger-line.ts:24`). The headline is built in `dispatcher/backend/trigger-phrase.ts:193-202`, and the fields are read in `context-builder.ts:253-273`.

## While noticing takes over

Noticing takes over only while it can ask (`noticing-source.ts:158`). These sources change:

- **Screen changes.** The screen source is off (`wire-sources.ts:168`, `screen-source.ts:79`).
- **Idle cues.** A due idle cue goes to noticing as a `quiet` moment. With `character.speaks_when_quiet` off, nothing fires (`proactive-source.ts:73-76`, `noticing-source.ts:402-404`).
- **Thread groups.** A batched Thread group never leaves alone on the batch timer or the free-slot edge (`signals-source.ts:151-154`, `dispatcher.ts:637`, `wire-dispatcher.ts:339`). A Thread group that becomes deliverable is a `news` moment (`signals-source.ts:284-296`).
- **Other producers.** Their batched groups go out as usual (`signals-source.ts:151-154`).

While the key is refused or the quota is used up, noticing does not take over. The sources above work as usual (`noticing-source.ts:158`, `decision-health.ts:33-44`).

## Failures and asking again

- **Refused** (401 or 403 from Google, `API_KEY_INVALID`, or 401 from Alibaba). No asks until the connection changes (`decision-health.ts:47-48`, `:33-35`, `google.ts:54-56`, `alibaba.ts:57-61`). A change of key, address or provider resets it (`wire-noticing.ts:107-112`, `noticing-source.ts:424-427`).
- **Quota used up, with a reset time** (Google's per-day quota). Asks again after midnight Pacific (`google.ts:24-29`, `:57-58`, `decision-health.ts:37-39`).
- **Quota used up, with no reset time** (Alibaba `insufficient_quota`). Asks again after one hour (`alibaba.ts:59`, `decision-health.ts:6`, `:41`).
- **Unreachable.** Timeouts, other errors, and answers that cannot be read. Asks again at the next moment (`decision-health.ts:55-57`, `:43`, `decision-client.ts:99-115`).
- A good answer clears the state (`decision-health.ts:28-30`, `:45`).

## Log lines

- `decision`, one per answer. Fields: `moment`, `reason` (a reason id, or `none`), `probability`, `tokens` and `ms`. A failed call logs `kind` with probability 0 and tokens 0 (`noticing-source.ts:314`, `:322-328`).
- `reason_ended`, for each reason of a trigger that noticing made. Fields: `reason` and `outcome`, which is `spoken` or `silent`. A dropped reason logs `outcome: "dropped"` and `why`, one of `after 10 minutes`, `row gone`, `replaced` or `deleted` (`noticing-source.ts:179`, `:428-441`).
- `decision_call`, from the client: `provider`, `outcome`, `status`, `tokens` and `ms` (`decision-client.ts:55-61`).

No line holds a key, a window title or a body. Window titles are also left out of the stored context and the turn records. The stored copies drop each window's title, and the noticed windows (`io/chat/conversation/context-history.ts:36-40`, `:68-85`, `:102-111`; `dispatcher/backend/turn-recording.ts:94`).

## Settings

The rows are in [Configuration](configuration.md#noticing).
