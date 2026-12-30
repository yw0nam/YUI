/**
 * TTFT filler pool resolution — pure helper shared by main.ts's filler wiring.
 *
 * Effective pool for a language resolves each tier independently:
 *   - disabled → every tier empty
 *   - each list tier = custom tier if ≥1 entry, else config.pools[lang]'s tier
 *   - tool = custom.tool if it has ≥1 key, else config.pools[lang]?.tool
 *
 * Both inputs are read live (current snapshots) by the caller so a hot-reload of
 * filler.json or a settings change takes effect on the next turn.
 */

import {
  type FillerConfig,
  type FillerPool,
  type FillerTier,
  LIST_TIERS,
} from "../../../config/validators/filler";
import type { FillerSettings } from "../../../settings/voice/filler-settings";
import { createSentenceSegmenter } from "../tts/sentence-segmenter";
import { createEmojiStripper } from "../tts/strip-emoji";

/** A pool with every list tier present and empty. */
export function emptyFillerPool(): FillerPool {
  return {
    first: [],
    sleep_talk: [],
    wake_light: [],
    wake_deep: [],
    repeat: [],
    long_wait: [],
    tool: {},
    timeout: [],
    unreachable: [],
    threads_open: [],
    threads_raise: [],
    ask_allow: [],
    ask_choose: [],
    ask_allow_interject: [],
    ask_choose_interject: [],
    resume: [],
    quit_confirm: [],
  };
}

export function effectiveFillerPool(settings: FillerSettings, config: FillerConfig): FillerPool {
  if (!settings.enabled) return emptyFillerPool();
  const lang = settings.language;
  const custom = settings.customPools[lang];
  const configPool = config.pools[lang];
  const out = emptyFillerPool();
  for (const tier of LIST_TIERS) {
    const customTier = custom?.[tier];
    out[tier] = customTier && customTier.length > 0 ? customTier : (configPool?.[tier] ?? []);
  }
  const customTool = custom?.tool;
  out.tool =
    customTool && Object.keys(customTool).length > 0 ? customTool : (configPool?.tool ?? {});
  return out;
}

/**
 * The sentences a pool phrase actually reaches TTS as: the speech path strips emoji and splits on
 * sentence boundaries before submitting, so a phrase carrying either never arrives as written.
 * Runs the production stripper and segmenter so the two stay in step.
 */
export function phraseSentences(phrase: string): string[] {
  const stripper = createEmojiStripper();
  const segmenter = createSentenceSegmenter();
  const sentences = segmenter.push(stripper.push(phrase) + stripper.flush());
  const rest = segmenter.flush();
  return rest ? [...sentences, rest] : sentences;
}

/** One filler line's cache key: its sentence with the voice that kind speaks it in. */
export function fillerLineKey(
  sentence: string,
  voice: Record<string, unknown> | undefined,
): string {
  return JSON.stringify([sentence, voice ?? null]);
}

/** The keys of every sentence the current pools can submit, each with its kind's voice. */
export function fillerSubmissions(
  pool: FillerPool,
  voiceOf: (tier: FillerTier) => Record<string, unknown> | undefined,
): Set<string> {
  const submissions = new Set<string>();
  for (const tier of LIST_TIERS) {
    const voice = voiceOf(tier);
    for (const phrase of pool[tier]) {
      for (const sentence of phraseSentences(phrase)) {
        submissions.add(fillerLineKey(sentence, voice));
      }
    }
  }
  const toolVoice = voiceOf("tool");
  for (const phrase of Object.values(pool.tool).flat()) {
    for (const sentence of phraseSentences(phrase)) {
      submissions.add(fillerLineKey(sentence, toolVoice));
    }
  }
  return submissions;
}
