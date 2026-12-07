# Calendar wiring for the daily briefing

This recipe feeds the daily briefing from the calendar and mail tools the backend agent
already has. YUI keeps no calendar client, no OAuth flow and no iCalendar parser: an agent
or a scheduled job reads the events with the tool it was given, formats them as refs, and
pipes them into `briefing.py write --source calendar`.

Read `producer-contract.md` first. It holds every cap and the file shape; this page adds
only what is calendar-specific.

## Gather

Use whichever calendar or mail skill, MCP tool or command the backend agent already has
attached, the same tools that answer "what is on my calendar today". Do not add a second
integration for YUI.

For each event of the day that matters, produce one ref:

| Ref field | Calendar value |
|---|---|
| `kind` | `event` |
| `title` | The event's title |
| `url` | The event's own link, or the calendar's day view with a fragment unique to the event |
| `at` | The event's start, as an ISO-8601 timestamp with the user's offset |
| `excerpt` | The time range and place, one line, at most 280 characters |

A ref needs an `http` or `https` `url` even when the event has no link. Two refs with the
same `url` do not both survive: the helper keeps the first and drops the rest
(`scripts/briefing.py`). So a link-less event takes the day view with a fragment of its
own, `<day-view>#<event-id>`, such as
`https://calendar.example.com/day/2026-12-07#focus-0930`, and every event keeps a distinct
`url`.

An event that needs a decision keeps the same ref here; the Thread in the next step is what
asks for the decision, not a second ref.

## Write

Sort the refs **newest `at` first** and keep at most 30. The helper keeps the first 30 it
reads, so a list in ascending start time loses the day's later events.

```bash
gather-calendar | python3 "$SKILL_DIR/scripts/briefing.py" write --source calendar
```

A sample payload, with the events newest first:

```json
{
  "summary": "3 events today, 1 conflict",
  "sources": [{ "name": "calendar", "status": "ok" }],
  "refs": [
    {
      "kind": "event",
      "title": "Design review",
      "url": "https://calendar.example.com/event/design-review",
      "at": "2026-12-07T16:15:00+09:00",
      "excerpt": "16:15–17:00 · Room 3, with the platform team."
    },
    {
      "kind": "event",
      "title": "1:1 with Mina",
      "url": "https://calendar.example.com/day/2026-12-07#mina-1600",
      "at": "2026-12-07T16:00:00+09:00",
      "excerpt": "16:00–16:30 · overlaps the design review."
    },
    {
      "kind": "event",
      "title": "Focus block",
      "url": "https://calendar.example.com/day/2026-12-07#focus-0930",
      "at": "2026-12-07T09:30:00+09:00",
      "excerpt": "09:30–11:00 · no meetings."
    }
  ]
}
```

`refs` are newest first: 16:15 precedes 16:00, which precedes 09:30. The design review and
the 1:1 overlap from 16:15 to 16:30, which is the conflict the summary names. A source that
fails to answer still appears in `sources[]` with `status: "failed"`, so the rest of the
briefing reaches the user.

## Post the decisions to Threads

The spoken briefing carries every event. A Thread carries only what the user must decide: a
double booking, an RSVP deadline, a meeting that moved and needs an answer. Keep
informational items out of Threads; a Thread that asks nothing teaches the user to ignore
the chip.

PUT `/threads/calendar:<safe-id>` with `state: "input-required"`, a `source` of your own
(for example `calendar`), a `title`, and one or two `entries` (`docs/reference/threads.md`
in the YUI repository; outside a checkout,
https://raw.githubusercontent.com/yw0nam/YUI/main/docs/reference/threads.md).

- The entire id, the `calendar:` prefix included, holds 1 to 128 ASCII letters, digits,
  `_`, `-`, `.`, or `:`. Replace every other character: `user@example.com` becomes
  `user-example.com`.
- Name the collision in the id, such as `calendar:conflict-2026-12-07-1600`, so a later run
  reaches the same Thread.
- One Thread per decision, updated at that one id. A second PUT appends its entries and
  clears the user's read mark, so skip the PUT when nothing changed.

## Who posts the Thread

Exactly one writer, chosen when the producer is built:

- **The producer job** posts the Thread in the same run as `briefing.py write`, when it can
  reach YUI's ingress. The decision waits before the user's first activity.
- **The backend agent** posts it once, on the `first_activity` turn that speaks the
  briefing, when the producer cannot write to YUI. It names only items the file holds.

Never both. Two writers append the same decision twice and clear the read mark twice, so
the user sees a duplicate and the Thread keeps coming back as waiting.

## Check

1. A manual run leaves today's `calendar.md` and `pending` prints it.
2. The file's refs are newest first, at most 30, each with `kind: "event"` and an `http` or
   `https` `url`.
3. Each decision item has one Thread in `input-required`, with an id of allowed characters
   that stays within 128 in all, prefix included.
4. A second run over an unchanged day sends no second PUT for the same decision.
