/**
 * overflow_titles — the title-only groups past the five-group batch cap.
 *
 * Owns the list of at most 20 titles, the count of titles left off the list, and the stamp
 * the count travels on at send time. Reads never change a group.
 */

import type { SignalGroup } from "../../../contract";

const TITLE_CAP = 20;

export type OverflowEntry = {
  sequence: number;
  group: SignalGroup;
  waitingSince: number;
};

const sameGroup = (a: SignalGroup, b: SignalGroup): boolean =>
  a.envelope.event_id === b.envelope.event_id && a.plugin === b.plugin;
const keyOf = (group: SignalGroup): string =>
  `${group.plugin ?? ""}\u0000${group.envelope.event_id}`;

export interface OverflowTitles {
  /** Adds one title-only entry; past the cap the oldest moves into the left-off count. */
  add(entry: OverflowEntry): void;
  /** Puts a restored title back; its stamped count returns through `addLeftOff`. */
  restore(entry: OverflowEntry): void;
  /** Adds a returned stamp's count of titles left off. */
  addLeftOff(more: number): void;
  /** Drops matching titles without changing the left-off count. */
  remove(match: (entry: OverflowEntry) => boolean): void;
  /** Drops a replaced group from the left-off identities so an update counts once. */
  forget(group: SignalGroup): void;
  has(group: SignalGroup): boolean;
  find(group: SignalGroup): OverflowEntry | undefined;
  entries(): readonly OverflowEntry[];
  groups(): SignalGroup[];
  earliestWaitingAt(allow: (entry: OverflowEntry) => boolean): number | undefined;
  /** Stamps the left-off count on the first sent title when every title is leaving. */
  stampForSend(leaving: readonly OverflowEntry[]): SignalGroup[];
  /** Removes the sent titles; the count clears once no title remains. */
  consume(groups: readonly SignalGroup[]): void;
}

export function createOverflowTitles(): OverflowTitles {
  const entries: OverflowEntry[] = [];
  const leftOffKeys = new Set<string>();
  let unknownLeftOff = 0;
  const leftOffCount = (): number => unknownLeftOff + leftOffKeys.size;

  function sortAndCap(): void {
    entries.sort((left, right) => left.sequence - right.sequence);
    while (entries.length > TITLE_CAP) {
      const shifted = entries.shift()!;
      leftOffKeys.add(keyOf(shifted.group));
    }
  }

  function removeEntries(match: (entry: OverflowEntry) => boolean): void {
    const kept = entries.filter((entry) => !match(entry));
    entries.splice(0, entries.length, ...kept);
  }

  return {
    add(entry) {
      leftOffKeys.delete(keyOf(entry.group));
      entries.push({ ...entry, group: { ...entry.group, items: [], overflow: { more: 0 } } });
      sortAndCap();
    },
    addLeftOff(more) {
      unknownLeftOff += more;
    },
    restore(entry) {
      leftOffKeys.delete(keyOf(entry.group));
      entry.group.overflow = { more: 0 };
      entries.push(entry);
      sortAndCap();
    },
    remove: removeEntries,
    forget(group) {
      leftOffKeys.delete(keyOf(group));
    },
    has: (group) => entries.some((entry) => sameGroup(entry.group, group)),
    find: (group) => entries.find((entry) => sameGroup(entry.group, group)),
    entries: () => entries,
    groups: () => entries.map(({ group }) => group),
    earliestWaitingAt(allow) {
      let earliest: number | undefined;
      for (const entry of entries) {
        if (!allow(entry)) continue;
        if (earliest === undefined || entry.waitingSince < earliest) earliest = entry.waitingSince;
      }
      return earliest;
    },
    stampForSend(leaving) {
      const more = leaving.length === entries.length ? leftOffCount() : 0;
      return leaving.map((entry, index) => {
        entry.group.overflow = { more: index === 0 ? more : 0 };
        return entry.group;
      });
    },
    consume(groups) {
      const gone = groups.filter((group) => group.overflow !== undefined);
      if (gone.length === 0) return;
      for (const group of gone) leftOffKeys.delete(keyOf(group));
      removeEntries((entry) => gone.some((group) => sameGroup(entry.group, group)));
      if (entries.length === 0) {
        leftOffKeys.clear();
        unknownLeftOff = 0;
      }
    },
  };
}
