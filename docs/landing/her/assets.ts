import rawAvatar from "../../../configs/avatar.json";
import rawEmotions from "../../../configs/emotion_registry.json";
import rawMotions from "../../../configs/motions.json";
import { validateAvatar } from "../../../src/config/validators/avatar";
import { validateEmotionRegistry } from "../../../src/config/validators/emotion-registry";
import { validateMotions } from "../../../src/config/validators/motions";
import type { EmotionRegistry, MotionRegistry, MotionRegistryEntry } from "../../../src/contract";
import modelUrl from "../assets/yui-landing.vrm?url";

const MOTION_URLS = import.meta.glob(
  [
    "../../../public/motions/calm.vrma",
    "../../../public/motions/idle_01.vrma",
    "../../../public/motions/idle_04.vrma",
    "../../../public/motions/idle_12.vrma",
    "../../../public/motions/drag.vrma",
    "../../../public/motions/falling.vrma",
    "../../../public/motions/landing.vrma",
    "../../../public/motions/idle_10.vrma",
    "../../../public/motions/sit_01.vrma",
    "../../../public/motions/sit_04.vrma",
    "../../../public/motions/sit_05.vrma",
    "../../../public/motions/suwari3.vrma",
    "../../../public/motions/entrance_peek.vrma",
    "../../../public/motions/entrance_pop.vrma",
    "../../../public/motions/tool_pull.vrma",
    "../../../public/motions/tool_tap.vrma",
    "../../../public/motions/tool_push.vrma",
    "../../../public/motions/tool_sit_pull.vrma",
    "../../../public/motions/tool_sit_tap.vrma",
    "../../../public/motions/tool_sit_push.vrma",
  ],
  { query: "?url", import: "default", eager: true },
) as Record<string, string>;

const KEPT_IDS = [
  "idle",
  "drag",
  "falling",
  "landing",
  "head_pat",
  "window_sit",
  "entrance_peek",
  "entrance_pop",
  "tool_pull",
  "tool_tap",
  "tool_push",
  "tool_sit_pull",
  "tool_sit_tap",
  "tool_sit_push",
];

const IDLE_VARIANTS = [
  "/motions/calm.vrma",
  "/motions/idle_01.vrma",
  "/motions/idle_04.vrma",
  "/motions/idle_12.vrma",
];

const WINDOW_SIT_VARIANTS = [
  "/motions/sit_01.vrma",
  "/motions/sit_04.vrma",
  "/motions/sit_05.vrma",
  "/motions/suwari3.vrma",
];

const allowedFiles = new Set(
  Object.keys(MOTION_URLS).map((key) => key.replace("../../../public", "")),
);

const validatedMotions = validateMotions("motions.json", rawMotions);

function motionUrl(path: string): string {
  const url = MOTION_URLS[`../../../public${path}`];
  if (!url) throw new Error(`no motion file for ${path}`);
  return url;
}

function cutMotion(id: string): MotionRegistryEntry {
  const entry = validatedMotions[id];
  if (!entry) throw new Error(`configs/motions.json has no ${id}`);
  const out: MotionRegistryEntry = { ...entry, vrma_path: motionUrl(entry.vrma_path) };
  delete out.closeness_variants;
  if (out.variants) {
    const kept =
      id === "idle"
        ? IDLE_VARIANTS
        : id === "window_sit"
          ? WINDOW_SIT_VARIANTS
          : out.variants.filter((path) => allowedFiles.has(path));
    out.variants = kept.map(motionUrl);
  }
  if (out.fallback !== undefined && !KEPT_IDS.includes(out.fallback)) delete out.fallback;
  return out;
}

export const motionRegistry: MotionRegistry = Object.fromEntries(
  KEPT_IDS.map((id) => [id, cutMotion(id)]),
);

export const emotionRegistry: EmotionRegistry = validateEmotionRegistry(
  "emotion_registry.json",
  rawEmotions,
);

const fullAvatar = validateAvatar("avatar.json", rawAvatar);

export const avatar = {
  framing: fullAvatar.framing,
  gaze: fullAvatar.gaze,
  entrance: fullAvatar.entrance,
  fall: fullAvatar.fall,
  walk: { floor_tolerance_px: fullAvatar.walk.floor_tolerance_px },
  hit_test: { alpha_threshold: fullAvatar.hit_test.alpha_threshold },
};

export async function fetchModel(onProgress: (share: number) => void): Promise<string> {
  onProgress(0);
  const response = await fetch(modelUrl);
  if (!response.ok) throw new Error(`model fetch failed: ${response.status}`);
  const total = Number(response.headers.get("content-length")) || 0;
  if (!response.body) {
    const blob = await response.blob();
    onProgress(1);
    return URL.createObjectURL(blob);
  }
  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value.slice());
    received += value.length;
    if (total > 0) onProgress(Math.min(1, received / total));
  }
  onProgress(1);
  return URL.createObjectURL(new Blob(chunks, { type: "model/gltf-binary" }));
}
