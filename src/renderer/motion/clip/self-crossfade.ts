/** Clip-cache key composition and playback clip selection. */
import type { AnimationClip } from "three";
import type { RootPoint } from "./recenter-root-motion";

/**
 * vrma_path + mirror + root-motion flags + root point → clip-cache key. Must match loadClip's key
 * composition. The root flags belong to the registry entry while the cache is keyed by
 * path, so they have to be in the key: two entries can share one .vrma and disagree on them.
 */
export function clipCacheKey(
  vrmaPath: string,
  mirrored: boolean,
  rootLockY = false,
  rootKeepXz = false,
  rootAt?: RootPoint,
): string {
  return `${vrmaPath}${mirrored ? "#mirror" : ""}${rootLockY ? "#ylock" : ""}${rootKeepXz ? "#keepxz" : ""}${rootAt ? `#root:${rootAt.y},${rootAt.z}` : ""}`;
}

/** The clip a new action plays: `clip` unless an action draws it, else a clone no action draws (made on demand). */
export function playbackClip(
  clip: AnimationClip,
  isDrawn: (c: AnimationClip) => boolean,
  fadeMs: number,
  clones: Map<string, AnimationClip[]>,
): AnimationClip {
  if (fadeMs <= 0 || !isDrawn(clip)) return clip;

  let list = clones.get(clip.uuid);
  if (!list) {
    list = [];
    clones.set(clip.uuid, list);
  }
  const free = list.find((c) => !isDrawn(c));
  if (free) return free;

  const clone = clip.clone();
  list.push(clone);
  return clone;
}
