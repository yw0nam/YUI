# A reminder before each meeting

The user asked to be told at that time, so the reminder takes Route A of `SKILL.md` § 2, with its
mark. "Set up a reminder 5 minutes before each meeting." is enough to start.

## Set it up

1. **Look first.** Find a calendar you can read, and a scheduler that runs a command with no
   model call and delivers its output to this chat. Without both, build nothing: answer with
   one plain sentence on what to connect or turn on, with no tool names, and stop there: "I
   can't see your calendar yet. Connect one to your agent, then ask me again."
2. **Settle the calendar.** With several, ask which one. With one, take it.
3. **Run a trial.** Write a plan with the next meeting (a made-up title when none is left) and a
   start five minutes from now, and make the reminder job. Then say in one reply that a trial
   reminder comes within two minutes, that a meeting added, moved or cancelled less than an hour
   ahead can be missed or told at its old time, and ask whether to keep the reminders once they
   have heard it.
4. **Keep or drop.** Keep: make the planning job, plan today at once, and say when the next
   reminder comes. Drop: remove the jobs and the plan file, and say so.

Done when: the user has answered keep or drop, the jobs and the plan file match the answer, and
the user has heard what step 4 says.

## The two jobs

They share one plan file. Name both paths in full, because a scheduled job may lack your
variables: `$SKILL_DIR` is this skill's directory, and `$PLAN` an absolute path in your
workspace, such as `<workspace>/yui-meetings.json`.

**The planning job** is an agent turn once an hour, from 07:00 to 19:00 in the user's time zone
unless they say otherwise. It reads today's calendar and replaces the plan with one entry per
meeting; all-day events and meetings the user declined stay out. A calendar it cannot read
leaves the plan as it is. Its final text is `[SILENT]`.

```bash
python3 "$SKILL_DIR/scripts/meeting_reminder.py" --plan "$PLAN" plan <<'JSON'
[{"id": "<calendar event id>", "start": "2026-12-22T16:15:00+09:00", "say": "Design review starts at 16:15."}]
JSON
```

`say` is your sentence, in the user's language.

**The reminder job** runs this command with no model call, on the cron schedule `* * * * *`. An
interval counted from the last run can skip every other minute.

```bash
python3 "$SKILL_DIR/scripts/meeting_reminder.py" --plan "$PLAN" due
```

It prints `[TIME_SENSITIVE]` and the sentence once per meeting, from five minutes before the
start, and nothing at any other minute, when nothing is delivered. The scheduler delivers that output to the YUI chat with
its header turned off, so the token stays first.

Schedulers take such a job in different ways:

- A script file and no command line: write a small script in its scripts folder that runs the
  command.
- Only from its own command line: use that. When your shell may not, give the user the one
  command to run, then go on with the trial.

**Why two jobs:** a scheduler may keep a scheduled run from adding jobs, so the planning job
adds none: it writes a file, and one standing job reads it.
