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
  /** Drops matching groups, listed or left off. */
  remove(match: (entry: OverflowEntry) => boolean): void;
  has(group: SignalGroup): boolean;
  find(group: SignalGroup): OverflowEntry | undefined;
  entries(): readonly OverflowEntry[];
  groups(): SignalGroup[];
  earliestWaitingAt(allow: (entry: OverflowEntry) => boolean): number | undefined;
  /** Stamps the first sent title with the left-off count, or with 0 when the count stays behind. */
  stampForSend(leaving: readonly OverflowEntry[], withLeftOff: boolean): SignalGroup[];
  /** Removes the sent titles, and the count when a stamp carried it. */
  consume(groups: readonly SignalGroup[]): void;
}

export function createOverflowTitles(): OverflowTitles {
  const entries: OverflowEntry[] = [];
  const leftOff = new Map<string, OverflowEntry>();
  let unknownLeftOff = 0;

  function sortAndCap(): void {
    entries.sort((left, right) => left.sequence - right.sequence);
    while (entries.length > TITLE_CAP) {
      const shifted = entries.shift()!;
      leftOff.set(keyOf(shifted.group), shifted);
    }
  }

  function removeEntries(match: (entry: OverflowEntry) => boolean): void {
    const kept = entries.filter((entry) => !match(entry));
    entries.splice(0, entries.length, ...kept);
    for (const [key, entry] of leftOff) if (match(entry)) leftOff.delete(key);
  }

  return {
    add(entry) {
      entries.push({ ...entry, group: { ...entry.group, items: [], overflow: { more: 0 } } });
      sortAndCap();
    },
    addLeftOff(more) {
      unknownLeftOff += more;
    },
    restore(entry) {
      leftOff.delete(keyOf(entry.group));
      entry.group.overflow = { more: 0 };
      entries.push(entry);
      sortAndCap();
    },
    remove: removeEntries,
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
    stampForSend(leaving, withLeftOff) {
      const more = withLeftOff ? unknownLeftOff + leftOff.size : 0;
      return leaving.map((entry, index) => {
        entry.group.overflow = { more: index === 0 ? more : 0 };
        return entry.group;
      });
    },
    consume(groups) {
      const gone = new Set(groups);
      if (groups.some((group) => (group.overflow?.more ?? 0) > 0)) {
        leftOff.clear();
        unknownLeftOff = 0;
      }
      const kept = entries.filter((entry) => !gone.has(entry.group));
      entries.splice(0, entries.length, ...kept);
    },
  };
}
