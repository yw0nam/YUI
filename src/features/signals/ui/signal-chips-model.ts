/** Signal chips model — the signal groups beside the avatar, newest first, in memory only. */

import type { SignalGroup } from "../../../contract";
import { DELEGATION_DONE_TTL_MS } from "../../../io/bridge/delegations/delegations-store";
import type { SignalRecord } from "../../../io/chat/conversation/signal-history-store";
import { DELEGATION_REFRESH_MS } from "../../../ui/chips/delegation-rows";
import { sameGroup, updateFor } from "../dispatcher/sent-group";

export interface SignalChipItem {
  group: SignalGroup;
  /** The group's delivery class. */
  delivery: "urgent" | "batched";
  received_at: number;
}

interface Held {
  group: SignalGroup;
  received_at: number;
}

export function createSignalChipsModel({
  history,
  now = Date.now,
}: {
  history: { records(): SignalRecord[]; subscribe(cb: () => void): () => void };
  now?: () => number;
}) {
  let held: Held[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;
  const subscribers = new Set<() => void>();

  const emit = (): void => {
    for (const cb of subscribers) cb();
  };

  // The expiry tick runs only while a batched chip exists.
  function syncTimer(): void {
    const needed = held.some((h) => h.group.envelope.delivery === "batched");
    if (needed && timer === null) timer = setInterval(expire, DELEGATION_REFRESH_MS);
    if (!needed && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  function expire(): void {
    const kept = held.filter(
      (h) =>
        h.group.envelope.delivery === "urgent" || now() - h.received_at < DELEGATION_DONE_TTL_MS,
    );
    if (kept.length === held.length) return;
    held = kept;
    syncTimer();
    emit();
  }

  /** A state's name: its event id and occurred time. */
  const stateOf = ({ event_id, occurred_at }: { event_id: string; occurred_at: number }): string =>
    `${occurred_at} ${event_id}`;
  /** The states a line began about since the window opened; a cut line leaves no record of its own. */
  const begun = new Set<string>();

  /** Whether a line began about `group`'s state, in this window or on a recorded turn. */
  const spoken = ({ envelope }: SignalGroup): boolean =>
    begun.has(stateOf(envelope)) ||
    history.records().some((r) => r.said && stateOf(r) === stateOf(envelope));

  // The record also reaches a reply that came after a newer turn had begun.
  function dropSpoken(): void {
    held = held.filter((h) => !spoken(h.group));
    syncTimer();
    emit();
  }

  const offHistory = history.subscribe(dropSpoken);

  return {
    add(group: SignalGroup): void {
      if (spoken(group)) return;
      const at = held.findIndex((h) => h.group.envelope.event_id === group.envelope.event_id);
      const old = held[at];
      // An older state is ignored, a resend keeps its place and time, and a newer state arrives anew.
      if (old && group.envelope.occurred_at < old.group.envelope.occurred_at) return;
      if (old && group.envelope.occurred_at === old.group.envelope.occurred_at)
        held[at] = { group, received_at: old.received_at };
      else held = [{ group, received_at: now() }, ...held.filter((h) => h !== old)];
      syncTimer();
      emit();
    },

    /** A plugin's update of a group it sent: its chip changes in place, and leaves with no items. */
    update(group: SignalGroup): void {
      const at = held.findIndex((h) => sameGroup(h.group, group));
      const old = held[at];
      if (!old) return;
      if (group.items.length === 0) held = held.filter((h) => h !== old);
      else held[at] = { group: updateFor(old.group, group), received_at: old.received_at };
      syncTimer();
      emit();
    },

    /** A line of a turn that ran with `groups` began: the chips of their states leave. */
    lineBegan(groups: readonly SignalGroup[]): void {
      if (groups.length === 0) return;
      for (const { envelope } of groups) begun.add(stateOf(envelope));
      dropSpoken();
    },

    dismiss(eventId: string): void {
      held = held.filter((h) => h.group.envelope.event_id !== eventId);
      syncTimer();
      emit();
    },

    list(): SignalChipItem[] {
      return held.map((h) => ({
        group: h.group,
        delivery: h.group.envelope.delivery,
        received_at: h.received_at,
      }));
    },

    subscribe(cb: () => void): () => void {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },

    dispose(): void {
      offHistory();
      if (timer !== null) clearInterval(timer);
      timer = null;
      subscribers.clear();
    },
  };
}

export type SignalChipsModel = ReturnType<typeof createSignalChipsModel>;
