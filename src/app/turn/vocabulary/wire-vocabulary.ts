/** The derived vocabulary every consumer declares, and its change announcements. */
import type { AppConfig, ConfigSection } from "../../../config/load";
import type { EndpointsConfig } from "../../../contract";
import {
  deriveExpressVocabulary,
  type ExpressVocabulary,
} from "../../../io/chat/vocabulary/express-vocabulary";
import { ttsAdapterOf } from "../../../io/voice/tts-providers/tts-adapters";
import type { ExpressMotionSettings } from "../../../settings/avatar/express-motion-settings";

export interface VocabularyWiring {
  /** The renderable vocabulary from the live config, the motion selection and the adapter's voice spec. */
  vocabulary: () => ExpressVocabulary;
  /** Called whenever the vocabulary may have moved; the socket diffs before it sends. */
  onConfigChange: (cfg: AppConfig, changed: ReadonlySet<ConfigSection>) => void;
  /** Called whenever the vocabulary may have moved. */
  subscribe: (cb: () => void) => () => void;
  dispose: () => void;
}

/** Owns the vocabulary every consumer declares (the tool schema and the push socket); effective endpoints keep device overrides ahead of disk edits. */
export function wireVocabulary(deps: {
  getConfig: () => AppConfig;
  getEndpoints: () => EndpointsConfig;
  /** The Voice page's provider and model edits land here, not in the disk config. */
  endpointsSettings: { subscribe(cb: () => void): () => void };
  /** Curates the motion vocabulary; a change is announced. */
  expressMotionSettings: {
    get(): ExpressMotionSettings;
    subscribe(cb: () => void): () => void;
  };
}): VocabularyWiring {
  const { getConfig, getEndpoints, endpointsSettings, expressMotionSettings } = deps;
  const listeners = new Set<() => void>();
  const announce = (): void => {
    for (const cb of [...listeners]) cb();
  };
  const vocabulary = (): ExpressVocabulary => {
    const endpoints = getEndpoints();
    return deriveExpressVocabulary(
      { ...getConfig(), endpoints },
      ttsAdapterOf(endpoints).voiceSpec({ model: endpoints.tts_model }),
      { expressMotions: expressMotionSettings.get() },
    );
  };

  // The selection is broadcast-synced, so this fires for the settings window's edit too.
  const unsubscribeExpressMotions = expressMotionSettings.subscribe(announce);
  const unsubscribeEndpoints = endpointsSettings.subscribe(announce);

  return {
    vocabulary,
    onConfigChange: (_cfg, _changed) => announce(),
    subscribe: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose: () => {
      unsubscribeExpressMotions();
      unsubscribeEndpoints();
    },
  };
}
