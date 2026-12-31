import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describe, expect, it, vi } from "vitest";
import type { MotionRegistry } from "../../../contract";
import { createClipLibrary } from "./clip-library";

vi.mock("@pixiv/three-vrm-animation", () => ({
  // One hips.position track whose X/Z mean is not zero (mean X = 2), so the
  // default recentring has something to move and root_keep_xz has something to keep.
  createVRMAnimationClip: () =>
    new THREE.AnimationClip("clip", 1, [
      new THREE.VectorKeyframeTrack("hips.position", [0, 1], [1, 2, 0, 3, 4, 0]),
      new THREE.QuaternionKeyframeTrack("leftUpperArm.quaternion", [0], [0, 0, 0, 1]),
      new THREE.QuaternionKeyframeTrack("rightUpperArm.quaternion", [0], [0, 0, 0, 1]),
    ]),
}));

function makeVrm(metaVersion = "1"): VRM {
  return {
    scene: new THREE.Object3D(),
    humanoid: { getNormalizedBoneNode: () => null },
    meta: { metaVersion },
  } as unknown as VRM;
}

/** A VRM whose humanoid exposes both upper arms, so the mirror swap has a bone pair. */
function makeRiggedVrm(metaVersion = "1"): VRM {
  const bones = new Map<string, THREE.Object3D>();
  for (const name of ["leftUpperArm", "rightUpperArm"]) {
    const bone = new THREE.Object3D();
    bone.name = name;
    bones.set(name, bone);
  }
  return {
    scene: new THREE.Object3D(),
    humanoid: { getNormalizedBoneNode: (name: string) => bones.get(name) ?? null },
    meta: { metaVersion },
  } as unknown as VRM;
}

function makeLibrary(registry: MotionRegistry = {}) {
  const loader = { loadAsync: vi.fn() };
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const clips = createClipLibrary({
    loader: loader as unknown as Pick<GLTFLoader, "loadAsync">,
    getRegistry: () => registry,
    log,
  });
  return { clips, loader };
}

describe("clip-library", () => {
  it("cache hit calls the loader once", async () => {
    const { clips, loader } = makeLibrary();
    loader.loadAsync.mockResolvedValue({ userData: { vrmAnimations: [{}] } });
    clips.onVrmLoaded(makeVrm());

    const first = await clips.load("a.vrma");
    const second = await clips.load("a.vrma");

    expect(loader.loadAsync).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });

  it.each([
    ["a per-load mirror swaps the bone names", true, true],
    ["a load without a mirror argument stays upright", undefined, false],
  ] as const)("%s", async (_title, loadMirror, swapped) => {
    const { clips, loader } = makeLibrary();
    loader.loadAsync.mockResolvedValue({ userData: { vrmAnimations: [{}] } });
    clips.onVrmLoaded(makeRiggedVrm());
    const clip = await clips.load("a.vrma", false, false, loadMirror);

    expect(clip!.tracks.map((track) => track.name)).toEqual([
      "hips.position",
      swapped ? "rightUpperArm.quaternion" : "leftUpperArm.quaternion",
      swapped ? "leftUpperArm.quaternion" : "rightUpperArm.quaternion",
    ]);
  });

  it("a failed load is never refetched", async () => {
    const { clips, loader } = makeLibrary();
    loader.loadAsync.mockRejectedValue(new Error("404"));
    clips.onVrmLoaded(makeVrm());

    expect(await clips.load("a.vrma")).toBeNull();
    expect(await clips.load("a.vrma")).toBeNull();
    expect(loader.loadAsync).toHaveBeenCalledTimes(1);
  });

  it("root_keep_xz keeps the authored hips X/Z; the default recentres from a second cache entry", async () => {
    const { clips, loader } = makeLibrary();
    loader.loadAsync.mockResolvedValue({ userData: { vrmAnimations: [{}] } });
    clips.onVrmLoaded(makeVrm());

    const kept = await clips.load("a.vrma", false, true);
    const recentred = await clips.load("a.vrma", false, false);

    // Two cache keys → both loads call the loader.
    expect(loader.loadAsync).toHaveBeenCalledTimes(2);
    expect(kept!.tracks[0]!.values).toEqual(new Float32Array([1, 2, 0, 3, 4, 0]));
    // X/Z centred on their own mean (2 / 0), Y kept.
    expect(recentred!.tracks[0]!.values).toEqual(new Float32Array([-1, 2, 0, 1, 4, 0]));
  });

  it("a load overtaken by a VRM swap returns null", async () => {
    const { clips, loader } = makeLibrary();
    let resolveLoad!: (value: unknown) => void;
    loader.loadAsync.mockReturnValue(
      new Promise((resolve) => {
        resolveLoad = resolve;
      }),
    );
    clips.onVrmLoaded(makeVrm());

    const pending = clips.load("a.vrma");
    clips.onVrmDisposed();
    clips.onVrmLoaded(makeVrm());
    resolveLoad({ userData: { vrmAnimations: [{}] } });

    expect(await pending).toBeNull();
  });

  it("a mirrored load the swap overtakes after the upright load resumed returns null and caches nothing", async () => {
    const { clips, loader } = makeLibrary();
    let resolveLoad!: (value: unknown) => void;
    loader.loadAsync.mockReturnValue(
      new Promise((resolve) => {
        resolveLoad = resolve;
      }),
    );
    clips.onVrmLoaded(makeVrm());

    const pending = clips.load("a.vrma", false, false, true);
    // The swap lands after the upright load resumed, in the window before the mirrored branch continues.
    resolveLoad({ userData: { vrmAnimations: [{}] } });
    queueMicrotask(() => {
      clips.onVrmDisposed();
      clips.onVrmLoaded(makeVrm());
    });

    expect(await pending).toBeNull();
    expect(await clips.load("a.vrma")).not.toBeNull();
    expect(loader.loadAsync).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a VRM 1.0 model", "1", false, [-1, -0.5, -0.25, 1, 1.5, -0.25]],
    ["a VRM 0.x model", "0", false, [-1, -0.5, 0.25, 1, 1.5, 0.25]],
    ["a mirrored clip", "1", true, [1, -0.5, -0.25, -1, 1.5, -0.25]],
  ] as const)("loads a clip at the given hips point: %s", async (_title, metaVersion, mirror, values) => {
    const { clips, loader } = makeLibrary();
    loader.loadAsync.mockResolvedValue({ userData: { vrmAnimations: [{}] } });
    clips.onVrmLoaded(mirror ? makeRiggedVrm(metaVersion) : makeVrm(metaVersion));

    const clip = await clips.load("a.vrma", false, false, mirror, { y: 0.5, z: -0.25 });

    const hips = clip!.tracks.find((track) => track.name === "hips.position")!;
    expect(Array.from(hips.values)).toEqual(values);
    expect(loader.loadAsync).toHaveBeenCalledTimes(1);
  });

  it("keeps a load without a point at the origin and ignores the point for a root_keep_xz clip", async () => {
    const { clips, loader } = makeLibrary();
    loader.loadAsync.mockResolvedValue({ userData: { vrmAnimations: [{}] } });
    clips.onVrmLoaded(makeVrm("1"));
    const atPoint = await clips.load("a.vrma", false, false, false, { y: 0.5, z: -0.25 });
    const atOrigin = await clips.load("a.vrma");

    expect(Array.from(atPoint!.tracks[0]!.values)).toEqual([-1, -0.5, -0.25, 1, 1.5, -0.25]);
    expect(Array.from(atOrigin!.tracks[0]!.values)).toEqual([-1, 2, 0, 1, 4, 0]);
    expect(loader.loadAsync).toHaveBeenCalledTimes(2);

    const kept = await clips.load("a.vrma", false, true, false, { y: 0.5, z: -0.25 });
    const keptPlain = await clips.load("a.vrma", false, true);
    expect(kept).toBe(keptPlain);
    expect(Array.from(kept!.tracks[0]!.values)).toEqual([1, 2, 0, 3, 4, 0]);
    expect(loader.loadAsync).toHaveBeenCalledTimes(3);
  });

  it("preload fills the upright clip that duration and travelY read", async () => {
    const { clips, loader } = makeLibrary({
      a: {
        vrma_path: "a.vrma",
        kind: "oneshot",
        loop: false,
        priority: 70,
        interrupt_policy: "replace",
      },
    });
    loader.loadAsync.mockResolvedValue({ userData: { vrmAnimations: [{}] } });
    clips.onVrmLoaded(makeRiggedVrm());

    expect(clips.duration("a")).toBeNull();

    await clips.preload("a");
    expect(clips.duration("a")).toBe(1);
    expect(clips.travelY("a")).not.toBeNull();
  });
});
