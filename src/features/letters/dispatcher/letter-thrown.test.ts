import { expect, it } from "vitest";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import { pushLetterThrown } from "./letter-thrown";

it.each([
  ["an open letter", null, false],
  ["a past letter", 3000, true],
] as const)("a throw of %s puts one event with the letter's text, times and state on the bus", (_, closed_at, past) => {
  const pushed: BusEnvelope[] = [];
  const bus = {
    push: (env: BusEnvelope) => {
      pushed.push(env);
      return true;
    },
  };

  pushLetterThrown(
    bus,
    { id: "a", text: "Walk in the rain.", written_at: 1000, read_at: 2000, closed_at },
    5000,
  );

  expect(pushed).toEqual([
    {
      source: "letters_source",
      event_name: "proactive.letter_thrown_away",
      ts: 5000,
      payload: { text: "Walk in the rain.", written_at: 1000, read_at: 2000, past },
    },
  ]);
});
