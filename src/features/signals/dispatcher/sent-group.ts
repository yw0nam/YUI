/** Sent group — what names a signal group a producer sent, and what a plugin's update may change in it. */

import type { SignalGroup } from "../../../contract";

/** The event id and the sending plugin name a group; two plugins may use one event id. */
export const groupKey = (group: SignalGroup): string =>
  `${group.plugin ?? ""}\u0000${group.envelope.event_id}`;

export const sameGroup = (a: SignalGroup, b: SignalGroup): boolean => groupKey(a) === groupKey(b);

/** The update as the group it changes takes it: never more urgent than the group was sent, so it brings no turn forward. */
export function updateFor(sent: SignalGroup, update: SignalGroup): SignalGroup {
  const { interruption_level: _ignored, ...envelope } = update.envelope;
  const { delivery, interruption_level } = sent.envelope;
  return {
    ...update,
    envelope: {
      ...envelope,
      ...(delivery === "batched" ? { delivery } : {}),
      ...(interruption_level === undefined ? {} : { interruption_level }),
    },
  };
}
