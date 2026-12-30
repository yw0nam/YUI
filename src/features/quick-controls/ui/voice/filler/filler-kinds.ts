/** Pure data and phrase resolution for the 17 filler kinds and 11 emotion choices. */

import type { FillerPool, FillerTier } from "../../../../../config/validators/filler";
import type { FillerEmotionChoice } from "../../../../../settings/voice/filler-emotions";

export const KIND_GROUPS: readonly {
  id: string;
  kinds: readonly { key: FillerTier; cls: string }[];
}[] = [
  {
    id: "wait",
    kinds: [
      { key: "first", cls: "first" },
      { key: "repeat", cls: "repeat" },
      { key: "long_wait", cls: "long-wait" },
      { key: "tool", cls: "tool" },
      { key: "timeout", cls: "timeout" },
      { key: "unreachable", cls: "unreachable" },
    ],
  },
  {
    id: "armchair",
    kinds: [
      { key: "sleep_talk", cls: "sleep-talk" },
      { key: "wake_light", cls: "wake-light" },
      { key: "wake_deep", cls: "wake-deep" },
    ],
  },
  {
    id: "asking",
    kinds: [
      { key: "ask_allow", cls: "ask-allow" },
      { key: "ask_choose", cls: "ask-choose" },
      { key: "ask_allow_interject", cls: "ask-allow-interject" },
      { key: "ask_choose_interject", cls: "ask-choose-interject" },
      { key: "resume", cls: "resume" },
    ],
  },
  {
    id: "threads_quit",
    kinds: [
      { key: "threads_open", cls: "threads-open" },
      { key: "threads_raise", cls: "threads-raise" },
      { key: "quit_confirm", cls: "quit-confirm" },
    ],
  },
];

export const ALL_KINDS = KIND_GROUPS.flatMap((group) => group.kinds);

export const EMOTION_ORDER: readonly FillerEmotionChoice[] = [
  "none",
  "neutral",
  "happy",
  "sad",
  "relaxed",
  "surprised",
  "curious",
  "thinking",
  "embarrassed",
  "sleepy",
  "angry",
];

/** Splits a phrase textarea into trimmed non-empty lines. */
export const parseLines = (value: string): string[] =>
  value
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

/** The single phrase a kind's row previews and sends on Try, with whether it came from user edits. */
export function previewPhrase(
  kind: FillerTier,
  pool: FillerPool | null,
  customPool: Partial<FillerPool> | undefined,
  shippedPool: FillerPool | undefined,
): { text: string; isCustom: boolean } {
  if (kind === "tool") {
    const customDefault = customPool?.tool?._default;
    const isCustom = (customDefault?.length ?? 0) > 0;
    const text =
      (pool ? pool.tool._default?.[0] : customDefault?.[0]) ??
      shippedPool?.tool._default?.[0] ??
      "";
    return { text, isCustom };
  }
  const customList = customPool?.[kind];
  const isCustom = (customList?.length ?? 0) > 0;
  const text = pool?.[kind][0] ?? customList?.[0] ?? "";
  return { text, isCustom };
}
