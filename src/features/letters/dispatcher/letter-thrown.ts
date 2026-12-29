/** Tells the character that the user threw one of her letters away. */

import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { Letter } from "../../../settings/letters/letters-store";

export function pushLetterThrown(
  _bus: Pick<EventBus, "push">,
  _letter: Letter,
  _now: number,
): void {}
