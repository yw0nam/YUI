---
name: yui-routine
description: "Run the user's everyday routines with YUI: a 25- or 50-minute co-working Focus, reminders and check-ins delivered by the backend agent's own scheduler, daily Top-3 goals and dated reflections kept in the agent's own memory, and continuity between the desk and the user's phone. Use when the user wants a Focus block, a standing reminder, a reminder before each meeting on their calendar, a hydration or stretch nudge, daily goals, an end-of-day reflection, or the same schedule on another channel."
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
quiet, while the user's messages still go through. A break of 5 or 10 minutes follows it,
and in the break she talks as usual. The status label and the Rest pill count the minutes
left of both.

### Start a block

Only the user starts a Focus. Start one for them when they ask for it, never on your own.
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

This write carries no goal. The user types one line about their work when they start the
block from the Character menu. YUI keeps it for that block and its break, and for another
block started from the button at the break's end.

`pace.rest` is device-wide: the block starts for every character, not only the one the user
is talking to. Treat it as the user's own timer.

Read the result before you speak about it. `ok` or `ok: <note>` means the block runs, and
the note is the user's own words on the card; read it and treat the write as a success.
`denied` or `denied: <note>` means the user refused. `no answer` means the card timed out.
`error: invalid pace.rest` means the value was refused. On a refusal, say what happened in
one line and do not send the same write again in that turn.

A write of the value the row already reads changes nothing and raises no card. Read the
running choice first when you are unsure whether a block is on:

```js
return await yui.settings.read();
```

### During a block

Her replies are written in the bubble and not spoken, so keep each to the user's question
and short enough to read. The `do not disturb` line says so, and carries the user's goal and
how many items wait. Do not bring the waiting items up. Open `yui.waiting` only when the
user asks what came in.

### End a block early

```js
return await yui.settings.write(
  { pace: { rest: "off" } },
  { why: "Stopping the focus block at the user's request." },
);
```

Writing `off` ends the running Focus and starts its break, and the `main` window then queues
one `trigger: focus ended` turn. A block ended within its first minute has no break and no
turn. With nothing running, `off` changes nothing and raises no card.

During a break `pace.rest` already reads `off`, so writing `off` does not end the break. The
user ends it with End now, in the Character menu's Rest list or on the status label.

### When a block ends

Both an elapsed timer and `off` fire `trigger: focus ended`, queued by the `main` window
only. The turn carries `planned_min`, `elapsed_min`, `ended_early`, `goal` (when the user
typed one) and `break_min`
(`docs/reference/client-context.md`; outside a checkout,
https://raw.githubusercontent.com/yw0nam/YUI/main/docs/reference/client-context.md).

`main`'s waiting candidates and deliverable signal groups ride on that same turn. Speak in
this order, in a few short sentences:

1. The goal: one line to what the user worked on. With no goal, one line to the block.
2. At most one waiting item, the one that matters most.
3. How many items remain, if any. They came with this turn and are no longer in
   `yui.waiting`, so keep what the user may ask about.

Then stop. No question about another block yet, no minute count as a scold. If the user
ended it early, say nothing about the shortfall unless they ask.

### When the break ends

A break that runs out fires `trigger: focus break ended`, with `planned_min` and the `goal`.
Ask once, in one line, whether to go again. YUI adds two buttons under the line, on her
bubble or in the message window: another block of the same length with the same goal, and Not
now. The unified chat window has none. They do not always show, so do not mention them.

Ask only on this turn. No answer means no, so do not ask again. If the user says yes in
words, start the block as above.

Done when: the block either runs after an Allow, or the user heard why it did not, its end
drew the goal and at most one item, and the end of the break drew one question.

## 2. Reminders and check-ins

Two delivery routes reach the user at the desk. Pick one per reminder by what it is for.
Never run both for the same reminder, or the user hears it twice.

### Route A: the backend agent's scheduler over the WebSocket transport

A job of the backend agent's native scheduler runs at its due time and sends the turn over
WebSocket, so the backend model runs then and not when the user next returns.

During a Rest, a Focus or Quiet, and while she is stepped aside or the screen is locked, YUI
drops a turn it did not ask for. It does not come back later. Only a reminder the user asked
for gets through, and only with its mark:

- Start the job's final text with `[TIME_SENSITIVE]`, exactly so, and then the reminder:
  `[TIME_SENSITIVE] It is three. Time to call the bank.` YUI removes the token before she
  speaks.
- Nothing may stand before the token, so turn off any header the scheduler adds to a job's
  output. The adapter's README under `integrations/` names the setting.
- She says it aloud in a Focus too, and the line stays on her bubble until the user presses
  Got it, writes to her, or she says something else.
- When she is stepped aside or the screen is locked, it waits for the user's return.

Whether a report that arrives while YUI is disconnected is dropped or held for reconnect
depends on the backend integration; do not promise either.

Use it for a reminder the user asked for at a set time, and for ephemeral check-ins, a water or
stretch nudge and anything whose value passes with the moment. An item that must wait through
Rest, Focus, or Quiet and be spoken after the hold clears belongs on Route B.

The job addresses the YUI chat in the way that agent's own configuration names a chat. That
wiring is the integration's, not this skill's: each adapter under
[`integrations/`](https://github.com/yw0nam/YUI/tree/main/integrations) documents its own
setup. Do not build a scheduler for the agent; use the one it already runs.

### Route B: a zero-model producer posting to `/signals`

A small script, webhook or cron job posts a JSON envelope to YUI's loopback ingress without
calling a model first, so a reminder costs nothing while it waits. Use it for a reminder
that should wait quietly in YUI's buffer during Rest, Focus, or Quiet without spending a
model call until the hold clears.

These are YUI's bounds, not a delivery guarantee:

- Each buffer keeps at most the five newest groups and drops the oldest past five.
- While **External signals** is off, the client drops every group the HTTP routes send.
- A preset switch drops the groups still buffered in that window.
- HTTP 200 means the ingress accepted the wire shape; it does not confirm that the user
  heard the reminder.

Turn **External signals** on before the first post: Settings → Proactive → What she reacts
to → External signals, whose loopback listener defaults to `http://127.0.0.1:8770`. Restart
YUI so the routes follow the switch. Step 3 of `skills/thread-producer/SKILL.md` holds the
check; outside a checkout,
https://raw.githubusercontent.com/yw0nam/YUI/main/skills/thread-producer/SKILL.md.

The envelope (`docs/reference/signals-ingress.md`; outside a checkout,
https://raw.githubusercontent.com/yw0nam/YUI/main/docs/reference/signals-ingress.md) carries
`source`, `event_type`, `delivery` (`urgent` or `batched`), a stable `event_id`, and
`occurred_at` in epoch milliseconds. A repeat with the same `event_id` replaces the waiting
group instead of adding one. `POST /signals` reaches the main window's character; `POST
/presets/<id>/signals` reaches the pet window bound to that preset. `urgent` fires at once
when the user is present and the character is idle; otherwise, or while a Rest, Focus, or
Quiet hold is active, it waits in the buffer for the next present or idle edge after the
hold clears. `batched` waits for the five-minute batch interval.

For a reminder the user asked for at a set time, add `"interruption_level": "time-sensitive"`
beside `delivery`. YUI then sends it at once, in a Rest, a Focus or Quiet too, whether or not
the user has touched the mouse, and she says it as on Route A.

`yui.waiting.list()` shows what a window still holds, buffered groups included, and
`yui.waiting.read(id)` opens one. `yui.waiting.ended(hours?)` counts how her self-started
candidates ended in that window and lists the newest 40 with the holds that kept each waiting.

### Both routes keep

- **The mark is for what the user asked for.** Use `[TIME_SENSITIVE]` or `interruption_level`
  only when the user asked to be told this at this time. A check-in you thought of, a briefing,
  news and a nudge never carry it: they would interrupt a Focus the user started to be left
  alone. Never put the token in a reply to the user.
- **One nudge, one reminder.** A nudge the user did not answer is not repeated on a timer.
  Send it once, and again only when the user asks or the fact changed.
- **Respect Quiet.** An Active hours `off` span holds the same triggers as a Rest, in that
  one pet window. An unmarked WebSocket turn is lost then, so an item that must reach the user
  after the hold clears goes by Route B.
- **Name the reason.** The scheduled item or the signal's label is the reason she speaks;
  the words that follow it are the agent's.

Done when: each reminder has one route, one owner, and no repeat loop.

### A reminder before each meeting

The user asked to be told at that time, so each reminder takes Route A with its mark. Two jobs
of the agent's own scheduler share one plan file, and the second runs no model.
`$SKILL_DIR` is this skill's directory, and `$PLAN` is an absolute path in your workspace,
such as `<workspace>/yui-meetings.json`.

1. **The planning job** is an agent turn once an hour, from 07:00 to 19:00 in the user's time
   zone unless they say otherwise. It reads today's calendar and replaces the plan, one entry
   per meeting, without all-day events and meetings the user declined:

   ```bash
   python3 "$SKILL_DIR/scripts/meeting_reminder.py" --plan "$PLAN" plan <<'JSON'
   [{"id": "<calendar event id>", "start": "2026-12-22T16:15:00+09:00", "say": "Design review starts at 16:15."}]
   JSON
   ```

   `say` is your sentence, in the user's language. The job has nothing to tell, so its final
   text is `[SILENT]`. When the calendar cannot be read, leave the plan as it is.
2. **The reminder job** runs a command every minute with no model call, and the scheduler
   delivers what it prints to the YUI chat, with no header. Give it the cron schedule
   `* * * * *`: an interval counted from the last run can skip every other minute.

   ```bash
   python3 "$SKILL_DIR/scripts/meeting_reminder.py" --plan "$PLAN" due
   ```

   It prints `[TIME_SENSITIVE]` and the sentence once per meeting, from five minutes before the
   start. At any other minute it prints nothing, and nothing is delivered.

Both jobs name the two paths in full, because a scheduled job may not have your variables. When
the scheduler takes a script file and no command line, write a small script in its scripts
folder that runs the command. When it takes such a job only from its own command line, use that;
when your shell may not, give the user the one command to run, then go on with the trial.

The planning job makes no jobs of its own, because a scheduler may keep a scheduled run from
adding any. The plan is as fresh as its last run: a meeting added, moved or cancelled less than
an hour ahead can be missed, or told at its old time. Say so when you set this up.

**Set it up from one sentence**, such as "Set up a reminder 5 minutes before each meeting."

1. Look before you ask: can you read a calendar, and can your scheduler run a command with no
   model call and deliver its output to this chat? When one is missing, answer with one
   plain sentence on what to connect or turn on, with no tool names, and stop: "I can't see your
   calendar yet. Connect one to your agent, then ask me again."
2. Ask one question, which calendar to use, and only when you can read several.
3. Run a trial: put the next meeting in the plan with a start five minutes from now, or a
   made-up title when no meeting is left, and make the reminder job. Say that a trial reminder
   comes within two minutes, and ask in the same reply whether to keep the reminders once they
   have heard it.
4. Keep: make the planning job, plan today once now, and say when the next reminder comes. Drop:
   remove the jobs and the plan file, and say so.

Done when: the user has answered keep or drop, and you have done and said what that answer asks
for.

## 3. Daily Top-3 goals and dated reflections

This routine lives entirely in the backend agent's memory or notes tools. YUI stores no
daily goals, no streak and no reflection, and it keeps a Focus goal only as section 1 says, so
do not build one in the client.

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

The user chats with the same backend agent from a phone or a messaging channel between
stretches at the desk. Those channels share the agent's memory and scheduler, so a goal or
a reminder captured there already exists when the user sits down again.

- **One store.** Write goals and reminders where the agent reads them on every channel, so
  the phone turn and the desk turn see the same list.
- **Speak what is already known.** On a `first_activity` turn or a check-in, raise the open
  goal and the reminder that came due while the user was away. Do not re-ask what the phone
  conversation already settled.
- **One scheduler job.** A reminder set on the phone must not be duplicated by a second job
  created at the desk. Check the existing schedule before adding an entry.

Done when: a goal captured on another channel is spoken at the desk without being asked a
second time, and no reminder exists twice.
