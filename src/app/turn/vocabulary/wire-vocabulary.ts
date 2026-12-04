/** The derived vocabulary every consumer declares, and its change announcements. */
import type { AppConfig, ConfigSection } from "../../../config/load";
import type { EndpointsConfig } from "../../../contract";
import type { ExpressVocabulary } from "../../../io/chat/vocabulary/express-vocabulary";
import type { ExpressMotionSettings } from "../../../settings/avatar/express-motion-settings";

export interface VocabularyWiring {
  /** The renderable vocabulary from the live config, the motion selection and the adapter's voice spec. */
  vocabulary: () => ExpressVocabulary;
  /** Called whenever the vocabulary may have moved. */
  onConfigChange: (cfg: AppConfig, changed: ReadonlySet<ConfigSection>) => void;
  /** Called whenever the vocabulary may have moved. */
  subscribe: (cb: () => void) => () => void;
  dispose: () => void;
}

/** Stub until the live voice spec is wired. */
export function wireVocabulary(_deps: {
  getConfig: () => AppConfig;
  getEndpoints: () => EndpointsConfig;
  endpointsSettings: { subscribe(cb: () => void): () => void };
  expressMotionSettings: {
    get(): ExpressMotionSettings;
    subscribe(cb: () => void): () => void;
  };
}): VocabularyWiring {
  return {
    vocabulary: () => ({ emotionIds: [], motionIds: [], voice: null }),
    onConfigChange: () => {},
    subscribe: () => () => {},
    dispose: () => {},
  };
}