/** Tells the character that the user threw one of her letters away. */

import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { Letter } from "../../../settings/letters/letters-store";

export function pushLetterThrown(bus: Pick<EventBus, "push">, letter: Letter, now: number): void {
  const { text, written_at, read_at, closed_at } = letter;
  bus.push({
    source: "letters_source",
    event_name: "proactive.letter_thrown_away",
    ts: now,
    payload: { text, written_at, read_at, past: closed_at !== null },
  });
}
