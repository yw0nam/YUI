/** Clip-cache key composition and playback clip selection. */
import type { AnimationClip } from "three";

/**
 * vrma_path + mirror + root-motion flags → clip-cache key. Must match loadClip's key
 * composition. The root flags belong to the registry entry while the cache is keyed by
 * path, so they have to be in the key: two entries can share one .vrma and disagree on them.
 */
export function clipCacheKey(
  vrmaPath: string,
  mirrored: boolean,
  rootLockY = false,
  rootKeepXz = false,
): string {
  return `${vrmaPath}${mirrored ? "#mirror" : ""}${rootLockY ? "#ylock" : ""}${rootKeepXz ? "#keepxz" : ""}`;
}

/**
 * Resolves the clip an action should play: `clip` itself when no fade is asked or no action
 * draws it, else the first clone no action draws, else a fresh clone the caller fades in
 * beside the ones still on screen. Mutates `clones`, one list per base clip uuid; a list
 * holds at most one clip per fade that overlaps.
 */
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
