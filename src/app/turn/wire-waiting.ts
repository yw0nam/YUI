/** Builds the plain rows yui.waiting reads from the dispatcher's list and the signal buffers. */

import { kindOf, labelOf, waitedItemOf } from "../../dispatcher/backend/context-builder";
import type { Dispatcher } from "../../dispatcher/dispatcher";
import type { SignalsSource } from "../../features/signals";
import type { WaitingItem } from "../../io/chat/tools/run/waiting-api";

export interface WaitingSources {
  dispatcher: Pick<Dispatcher, "waiting">;
  signals: Pick<SignalsSource, "peek">;
}

export function waitingItemsOf(sources: WaitingSources): WaitingItem[] {
  const entries = sources.dispatcher.waiting().map(({ id, env }) => {
    const item = waitedItemOf(env);
    const label = labelOf(item);
    return {
      id,
      kind: kindOf(item),
      ...(label === undefined ? {} : { label }),
      at: item.at,
      detail: item,
    };
  });
  const groups = sources.signals.peek().map((group) => ({
    id: `sig:${group.envelope.event_id}`,
    kind: "signal",
    label: `${group.envelope.source}/${group.envelope.event_type}`,
    at: group.envelope.occurred_at,
    detail: group,
  }));
  return [...entries, ...groups];
}
