import rawAvatar from "../../../configs/avatar.json";
import rawEmotions from "../../../configs/emotion_registry.json";
import rawMotions from "../../../configs/motions.json";
import { validateAvatar } from "../../../src/config/validators/avatar";
import { validateEmotionRegistry } from "../../../src/config/validators/emotion-registry";
import { validateMotions } from "../../../src/config/validators/motions";
import type { EmotionRegistry, MotionRegistry, MotionRegistryEntry } from "../../../src/contract";
import settleUrl from "../assets/settle.vrma?url";
import modelUrl from "../assets/yui-landing.vrm?url";

const MOTION_URLS = import.meta.glob(
  [
    "../../../public/motions/idle_12.vrma",
    "../../../public/motions/idle_14.vrma",
    "../../../public/motions/walk.vrma",
    "../../../public/motions/climb_up.vrma",
    "../../../public/motions/climb_up_done.vrma",
    "../../../public/motions/falling.vrma",
    "../../../public/motions/landing.vrma",
    "../../../public/motions/sit_01.vrma",
    "../../../public/motions/sit_03.vrma",
    "../../../public/motions/sit_05.vrma",
    "../../../public/motions/entrance_peek.vrma",
    "../../../public/motions/entrance_pop.vrma",
    "../../../public/motions/tool_pull.vrma",
    "../../../public/motions/tool_tap.vrma",
    "../../../public/motions/tool_push.vrma",
    "../../../public/motions/tool_sit_pull.vrma",
    "../../../public/motions/tool_sit_tap.vrma",
    "../../../public/motions/tool_sit_push.vrma",
    "../../../public/motions/tool_sit_puzzled.vrma",
    "../../../public/motions/tool_sit_solved.vrma",
    "../../../public/motions/guide_normal.vrma",
    "../../../public/motions/quit_take.vrma",
    "../../../public/motions/quit_return.vrma",
  ],
  { query: "?url", import: "default", eager: true },
) as Record<string, string>;

const KEPT_IDS = [
  "walk",
  "climb_up",
  "climb_up_done",
  "falling",
  "landing",
  "entrance_peek",
  "entrance_pop",
  "tool_pull",
  "tool_tap",
  "tool_push",
  "tool_sit_pull",
  "tool_sit_tap",
  "tool_sit_push",
  "tool_sit_puzzled",
  "tool_sit_solved",
  "guide",
  "quit_take",
  "quit_return",
];

const validatedMotions = validateMotions("motions.json", rawMotions);

function motionUrl(path: string): string {
  const url = MOTION_URLS[`../../../public${path}`];
  if (!url) throw new Error(`no motion file for ${path}`);
  return url;
}

/** An app motion on the page's own clips; the first stands for the pool. */
function cutMotion(id: string, clips?: readonly string[]): MotionRegistryEntry {
  const entry = validatedMotions[id];
  if (!entry) throw new Error(`configs/motions.json has no ${id}`);
  const { closeness_variants: _, fallback, variants: __, ...kept } = entry;
  const out: MotionRegistryEntry = { ...kept, vrma_path: clips?.[0] ?? motionUrl(entry.vrma_path) };
  if (clips && clips.length > 1) out.variants = [...clips];
  if (fallback !== undefined && KEPT_IDS.includes(fallback)) out.fallback = fallback;
  return out;
}

/** How she stands between clips: leaning with a hand behind her, or both hands behind her and her legs apart. */
export const STANCES = {
  lean: motionUrl("/motions/idle_12.vrma"),
  own: motionUrl("/motions/idle_14.vrma"),
};

/** `settle` is her hands going to her hips; the two seats are for telling and for watching. */
export const motionRegistry: MotionRegistry = {
  ...Object.fromEntries(KEPT_IDS.map((id) => [id, cutMotion(id)])),
  idle: cutMotion("idle", [STANCES.lean, STANCES.own]),
  window_sit: cutMotion("window_sit", [motionUrl("/motions/sit_01.vrma")]),
  sit_tell: cutMotion("window_sit", [motionUrl("/motions/sit_03.vrma")]),
  sit_lounge: cutMotion("window_sit", [motionUrl("/motions/sit_05.vrma")]),
  settle: cutMotion("guide", [settleUrl]),
};

export const emotionRegistry: EmotionRegistry = validateEmotionRegistry(
  "emotion_registry.json",
  rawEmotions,
);

export const avatar = validateAvatar("avatar.json", rawAvatar);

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
