#!/usr/bin/env python3
"""Keeps today's meetings in a plan file and prints the reminder that is due, with no model call.

  meeting_reminder.py --plan FILE plan < meetings.json   replaces the plan
  meeting_reminder.py --plan FILE due                    prints one marked line, or nothing

meetings.json is a list of {"id": event id, "start": ISO 8601 time with an offset, "say": the sentence}.
"""
import argparse
import datetime
import json
import os
import sys

LEAD = datetime.timedelta(minutes=5)
SAY_MAX = 200


def when(text):
    # Python before 3.11 reads no "Z".
    time = datetime.datetime.fromisoformat(text.replace("Z", "+00:00"))
    if time.tzinfo is None:
        raise ValueError(f"no offset in {text!r}")
    return time


def checked(meeting):
    fields = {key: str(meeting[key]).strip() for key in ("id", "start", "say")}
    try:
        when(fields["start"])
    except ValueError as error:
        raise ValueError(f"start: {error}") from error
    # A title is someone else's text: one line, so it cannot open a line of its own.
    fields["say"] = " ".join(fields["say"].split())[:SAY_MAX]
    if not fields["id"] or not fields["say"]:
        raise ValueError("id and say must not be empty")
    return fields


def load(path):
    try:
        with open(path, encoding="utf-8") as file:
            return json.load(file)
    except FileNotFoundError:
        return []


def store(path, value):
    with open(f"{path}.tmp", "w", encoding="utf-8") as file:
        json.dump(value, file, ensure_ascii=False)
    os.replace(f"{path}.tmp", path)


def due(path, now):
    meetings = {f"{m['id']} {m['start']}": m for m in load(path)}
    told = [key for key in load(f"{path}.told") if key in meetings]
    ready = [
        key
        for key, meeting in meetings.items()
        if key not in told and datetime.timedelta() < when(meeting["start"]) - now <= LEAD
    ]
    if ready:
        store(f"{path}.told", told + ready)
        print("[TIME_SENSITIVE] " + " ".join(meetings[key]["say"] for key in ready))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--plan", required=True, help="the plan file")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("plan")
    commands.add_parser("due").add_argument("--now", type=when, help="an ISO 8601 time, for a trial")
    args = parser.parse_args()
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    if args.command == "due":
        due(args.plan, args.now or datetime.datetime.now(datetime.timezone.utc))
        return
    try:
        meetings = [checked(meeting) for meeting in json.load(sys.stdin)]
    except (KeyError, TypeError, ValueError) as error:
        print(f"meeting_reminder: the plan is not replaced: {error}", file=sys.stderr)
        sys.exit(2)
    store(args.plan, meetings)


if __name__ == "__main__":
    main()
