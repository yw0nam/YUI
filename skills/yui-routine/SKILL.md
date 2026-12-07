---
name: yui-routine
description: "Run the user's everyday routines with YUI: a 25- or 50-minute co-working Focus, reminders and check-ins delivered by the backend agent's own scheduler, daily Top-3 goals and dated reflections kept in the agent's own memory, and continuity between the desk and the user's phone. Use when the user wants a focus session, a standing reminder, a hydration or stretch nudge, daily goals, an end-of-day reflection, or the same schedule on another channel."
license: PolyForm-Noncommercial-1.0.0
---

# yui-routine

YUI performs; the backend agent judges, remembers and schedules. This skill gives the
prompt-level shape of four routines and the exact client calls they need. It writes no
scheduler, keeps no store and holds no goals: those live in the backend agent's own
scheduler and in its memory or notes tools.

YUI's own API, every setting with its allowed values, and the usage rules are in the guide
that `yui_run` prints. Read it once per conversation, before the first routine call, when
this conversation has not read it yet:

```js
return await help()
```

The write and read shapes below hold on every transport that carries `yui_run`. On a
backend that cannot reach it, the memory and scheduling halves still work through the
agent's own tools; only the client-side calls are unavailable.

## 1. Co-working Focus

A Focus is a Rest choice of 25 or 50 minutes. It holds her own turns, so the block stays
quiet, while the user's messages still go through. The status label and the Rest pill count
the minutes left.

### Start a block

Ask how long the block is. Then start it:

```js
return await yui.settings.write(
  { pace: { rest: "focus_25" } },
  { why: "One 25-minute focus block on the release notes." },
);
```

`"focus_50"` starts the longer block. The patch is a JSON merge patch: the key is nested,
never a dotted path like `"pace.rest"`.

`pace.rest` is an allow row, so the write raises one Settings request card in the
character's Ask window, waits up to 60 s, and applies only after the user's Allow. The
`why` is what the user reads on the card, so name the work, not the setting.

`pace.rest` is device-wide: the block starts for every character, not only the one the user
is talking to. Treat it as the user's own timer.

Read the result before you speak about it: `ok` (allowed and running), `denied`,
`no answer`, or `error: invalid pace.rest`. On anything but `ok`, say what happened in one
line and do not send the same write again in that turn.

A write of the value the row already reads changes nothing and raises no card. Read the
running choice first when you are unsure whether a block is on:

```js
return await yui.settings.read();
```

### End a block early

```js
return await yui.settings.write(
  { pace: { rest: "off" } },
  { why: "Stopping the focus block at the user's request." },
);
```

Writing `off` ends the running Focus, and the `main` window then queues one
`trigger: focus ended` turn. With nothing running, `off` changes nothing and raises no
card.

### When a block ends

Both an elapsed timer and `off` fire `trigger: focus ended`. The turn carries
`planned_min`, `elapsed_min` and `ended_early`
(`docs/reference/client-context.md`). Greet the end in one short line, name what the user
finished, and stop there. No next-block pitch, no minute count as a scold, no reminder to
start another. If the user ended it early, say nothing about the shortfall unless they ask.

Done when: the block either runs after an Allow, or the user heard why it did not, and the
end of a block drew one short line.

## 2. Reminders and check-ins

Two delivery routes reach the user at the desk. Pick one per reminder by what it is for.
Never run both for the same reminder, or the user hears it twice.

### Route A: the backend agent's scheduler over the push transport

A job of the backend agent's native scheduler delivers its text straight to the YUI chat
over the push transport. It arrives as a spoken turn at the due time, Rest or Focus
included, and nothing piles up while the user is away from the desk.

Use it for ephemeral check-ins, a water or stretch nudge, a "leave for the appointment" cue,
and anything whose value passes with the moment.

The job addresses the YUI chat in the way that agent's own configuration names a chat. That
wiring is the integration's, not this skill's: each adapter under
[`integrations/`](https://github.com/yw0nam/YUI/tree/main/integrations) documents its own
setup. Do not build a scheduler for the agent; use the one it already runs.

### Route B: a zero-model producer posting to `/signals`

A small script, webhook or cron job posts a JSON envelope to YUI's loopback ingress without
calling a model first, so a reminder costs nothing while it waits. YUI buffers at most the
five newest groups per buffer while the character is in Rest or Focus, and while an Active
hours `off` span covers the time, shown as Quiet, then sends them together once the hold
clears.

Use it for a must-not-miss reminder, or one that should stay quiet through a Focus.

The envelope (`docs/reference/signals-ingress.md`) carries `source`, `event_type`,
`delivery` (`urgent` or `batched`), a stable `event_id`, and `occurred_at` in epoch
milliseconds. A repeat with the same `event_id` replaces the waiting group instead of
adding one. `POST /signals` reaches the main window's character; `POST
/presets/<id>/signals` reaches the pet window bound to that preset. `batched` waits for the
batch interval, while `urgent` waits for the user's next present or idle edge.

`yui.waiting.list()` shows what a window still holds, buffered groups included, and
`yui.waiting.read(id)` opens one.

### Both routes keep

- **One nudge, one reminder.** A nudge the user did not answer is not repeated on a timer.
  Send it once, and again only when the user asks or the fact changed.
- **Respect Quiet.** An Active hours `off` span holds the same triggers as a Rest, in that
  one pet window. A push turn is never held, so a reminder that must stay silent during a
  Quiet span goes by Route B, as `batched`.
- **Name the reason.** The scheduled item or the signal's label is the reason she speaks;
  the words that follow it are the agent's.

Done when: each reminder has one route, one owner, and no repeat loop.

## 3. Daily Top-3 goals and dated reflections

This routine lives entirely in the backend agent's memory or notes tools. YUI stores no
goals, no streak and no reflection, so do not build one in the client.

- **At most three goals a day**, each a bite-sized action, written where the agent already
  keeps its notes and dated with the local day.
- **Record preferences as they come up** ("mornings are for deep work", "no nudges before
  coffee"), so a later check-in respects them without asking again.
- **Append reflections.** End of a Focus block and end of the day each get a new dated
  entry. Never rewrite an entry the user wrote or an earlier reflection; correct a wrong one
  with a new entry saying what changed.
- **Recall naturally.** On a `first_activity` turn or a check-in, bring up a goal only while
  it is open and the moment fits. A finished day needs no recap unless the user asks.

When the user asks what their goals were, answer from the agent's own notes, not from what
this conversation happens to hold.

Done when: today's goals, the preferences they touch, and the reflection of a finished
block are each one dated entry in the agent's own store, and nothing new lives in YUI.

## 4. Away-from-desk continuity

The user chats with the same backend agent from a phone or a messaging channel between desk
sessions. Those channels share the agent's memory and scheduler, so a goal or a reminder
captured there already exists when the user sits down again.

- **One store.** Write goals and reminders where the agent reads them on every channel, so
  the phone turn and the desk turn see the same list.
- **Speak what is already known.** On a `first_activity` turn or a check-in, raise the open
  goal and the reminder that came due while the user was away. Do not re-ask what the phone
  conversation already settled.
- **One scheduler job.** A reminder set on the phone must not be duplicated by a second job
  created at the desk. Check the existing schedule before adding an entry.

Done when: a goal captured on another channel is spoken at the desk without being asked a
second time, and no reminder exists twice.
