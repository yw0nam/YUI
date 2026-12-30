/**
 * Session-scoped audio memo for filler lines.
 *
 * Filler comes from a small fixed pool, so the same line is otherwise re-synthesized over the
 * network every turn. This wrapper keeps each line's audio in memory for the session, keyed by its
 * sentence and its kind's voice: a TTS params change stales every entry and drops the whole map,
 * while a pool or emotion edit only evicts the lines whose key left the submissions. Backend
 * speech has no kind and passes straight through, reading and filling nothing.
 *
 * decodeAudioData detaches the buffer it receives, so the cache stores a copy and hands out copies.
 */

import type { FillerTier } from "../../../config/validators/filler";
import type { TtsSynth } from "../tts/tts-synth";
import { fillerLineKey } from "./filler-pool";

interface FillerAudioCacheDeps {
  synth: TtsSynth;
  /** The keys of every sentence the current filler pools can submit, each with its kind's voice. */
  submissions: () => Set<string>;
  /** The TTS params that affect the rendered audio, as one comparable string. */
  paramsKey: () => string;
  /** The voice a kind of filler line speaks in now; undefined when it has none. */
  voiceOf: (tier: FillerTier) => Record<string, unknown> | undefined;
}

interface FillerAudioCache {
  synth: TtsSynth;
  /** Whether this filler line can be spoken from the cache right now. Never synthesizes. */
  has: (text: string, tier: FillerTier) => boolean;
}

export function createFillerAudioCache(deps: FillerAudioCacheDeps): FillerAudioCache {
  const audio = new Map<string, ArrayBuffer>();
  let currentKey: string | undefined;
  let currentSubmissions: string | undefined;

  // Drops whatever the current params and pool no longer cover, before any read of the map.
  function sync(): { key: string; submissions: Set<string> } {
    const key = deps.paramsKey();
    if (key !== currentKey) {
      audio.clear();
      currentKey = key;
    }
    const submissions = deps.submissions();
    const joined = [...submissions].join("\n");
    if (joined !== currentSubmissions) {
      currentSubmissions = joined;
      for (const text of audio.keys()) {
        if (!submissions.has(text)) audio.delete(text);
      }
    }
    return { key, submissions };
  }

  return {
    synth: async (input, signal, opts) => {
      // A line with no kind is backend speech: it goes straight to the provider, options and all.
      if (opts?.tier === undefined) return deps.synth(input, signal, opts);

      const voice = deps.voiceOf(opts.tier);
      const lineKey = fillerLineKey(input, voice);
      const { key, submissions } = sync();
      if (!submissions.has(lineKey)) {
        return voice === undefined
          ? deps.synth(input, signal)
          : deps.synth(input, signal, { voice });
      }

      const hit = audio.get(lineKey);
      if (hit) return hit.slice(0);

      const wav =
        voice === undefined
          ? await deps.synth(input, signal)
          : await deps.synth(input, signal, { voice });
      // The params, pool or emotion may have moved on while this was in flight — audio for a line
      // that is now stale or gone no longer belongs here, and no later prune would catch it.
      const settled = sync();
      if (settled.key === key && settled.submissions.has(lineKey)) {
        audio.set(lineKey, wav.slice(0));
      }
      return wav;
    },

    has(text, tier) {
      sync();
      const voice = deps.voiceOf(tier);
      return audio.has(fillerLineKey(text, voice));
    },
  };
}
