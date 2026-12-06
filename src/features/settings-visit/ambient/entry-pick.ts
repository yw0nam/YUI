/** Picks her entry clip from the Entry set of her last backend emotion. */
import type { StageConfig } from "../../../config/validators/avatar/types";

/**
 * Her entry for `emotion`: the set that lists it, else plain, and one of its clips drawn by
 * `random`, never the set's `last` one while it holds another.
 */
export function pickEntry(
  sets: StageConfig["entry_sets"],
  emotion: string,
  last: ReadonlyMap<string, string>,
  random: () => number,
): { set: string; clip: string } {
  const set = Object.keys(sets).find((name) => sets[name]?.emotions.includes(emotion)) ?? "plain";
  const { clips } = sets[set] ?? sets.plain;
  const fresh = clips.filter((clip) => clip !== last.get(set));
  const pool = fresh.length > 0 ? fresh : clips;
  return { set, clip: pool[Math.floor(random() * pool.length)] as string };
}
