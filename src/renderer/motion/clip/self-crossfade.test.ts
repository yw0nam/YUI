import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { clipCacheKey, playbackClip } from "./self-crossfade";

function makeClip(): THREE.AnimationClip {
  return new THREE.AnimationClip("calm", 1, [
    new THREE.VectorKeyframeTrack(".position", [0, 1], [0, 0, 0, 1, 1, 1]),
  ]);
}

describe("three.js characterization: reset+fadeIn dips the sole active action's weight below 1", () => {
  it("reset+fadeIn on the sole active action dips its weight below 1", () => {
    const root = new THREE.Object3D();
    const mixer = new THREE.AnimationMixer(root);
    const clip = makeClip();

    const action = mixer.clipAction(clip);
    action.play();
    mixer.update(0.5);

    // Buggy same-clip re-trigger: reset+fadeIn ramps the sole active action's weight
    // down from 1 and back up, dipping the mixer toward the bind pose mid-fade.
    action.reset();
    action.fadeIn(0.2);
    action.play();
    mixer.update(0.1);

    expect(action.getEffectiveWeight()).toBeLessThan(1);
  });
});

describe("three.js characterization: crossFadeFrom does not silence the outgoing action's own 'finished'", () => {
  it("dispatches finished for the outgoing action mid-fade, motivating actionToId cleanup on replace", () => {
    const root = new THREE.Object3D();
    const mixer = new THREE.AnimationMixer(root);
    const clip = makeClip(); // 1s duration

    const outgoing = mixer.clipAction(clip);
    outgoing.setLoop(THREE.LoopOnce, 1);
    outgoing.clampWhenFinished = true;
    outgoing.play();
    mixer.update(0.95); // near the clip's own end

    const incoming = mixer.clipAction(clip.clone());
    incoming.reset();
    incoming.enabled = true;
    incoming.crossFadeFrom(outgoing, 0.2, false).play();

    let finishedAction: THREE.AnimationAction | null = null;
    mixer.addEventListener("finished", (e) => {
      finishedAction = e.action;
    });

    // Crosses the outgoing clip's own end while the crossfade is still in progress.
    mixer.update(0.1);

    expect(finishedAction).toBe(outgoing);
  });
});

describe("clipCacheKey", () => {
  it("appends #mirror only when mirrored", () => {
    expect(clipCacheKey("calm.vrma", false)).toBe("calm.vrma");
    expect(clipCacheKey("calm.vrma", true)).toBe("calm.vrma#mirror");
  });

  it("appends #ylock only when the root is locked vertically", () => {
    // The flag lives on the registry entry but the cache is keyed by path, so two
    // entries sharing one .vrma must not hand each other a detrended clip.
    expect(clipCacheKey("calm.vrma", false, false)).toBe("calm.vrma");
    expect(clipCacheKey("calm.vrma", false, true)).toBe("calm.vrma#ylock");
    expect(clipCacheKey("calm.vrma", true, true)).toBe("calm.vrma#mirror#ylock");
  });

  it("appends #keepxz only when the horizontal root motion is kept", () => {
    // Same key rule as #ylock: a kept clip and a recentred one must not share a cache entry.
    expect(clipCacheKey("calm.vrma", false, false, false)).toBe("calm.vrma");
    expect(clipCacheKey("calm.vrma", false, false, true)).toBe("calm.vrma#keepxz");
    expect(clipCacheKey("calm.vrma", true, true, true)).toBe("calm.vrma#mirror#ylock#keepxz");
  });
});

describe("playbackClip", () => {
  it.each([
    ["a fade of 0 with a drawn clip", 0, true],
    ["a 200 ms fade with a clip no action draws", 200, false],
  ] as const)("returns the clip unchanged: %s", (_title, fadeMs, isDrawn) => {
    const clip = makeClip();
    const clones = new Map<string, THREE.AnimationClip[]>();

    const result = playbackClip(clip, () => isDrawn, fadeMs, clones);

    expect(result).toBe(clip);
    expect(clones.size).toBe(0);
  });

  it("clones per base clip, and reuses a clone no action draws", () => {
    const upright = makeClip();
    const mirrored = upright.clone();
    const clones = new Map<string, THREE.AnimationClip[]>();
    const drawn = new Set<THREE.AnimationClip>([upright]);

    const first = playbackClip(upright, (c) => drawn.has(c), 200, clones);
    expect(first).not.toBe(upright);
    expect(clones.get(upright.uuid)).toEqual([first]);

    drawn.add(first);
    const second = playbackClip(upright, (c) => drawn.has(c), 200, clones);
    expect(second).not.toBe(first);
    expect(clones.get(upright.uuid)).toEqual([first, second]);

    drawn.delete(first);
    const reused = playbackClip(upright, (c) => drawn.has(c), 200, clones);
    expect(reused).toBe(first);
    expect(clones.get(upright.uuid)).toEqual([first, second]);

    // A mirror clip is a different base clip, so it keeps its own list.
    drawn.add(mirrored);
    const mirroredClone = playbackClip(mirrored, (c) => drawn.has(c), 200, clones);
    expect(clones.get(mirrored.uuid)).toEqual([mirroredClone]);
    expect(clones.get(upright.uuid)).toEqual([first, second]);
  });
});
