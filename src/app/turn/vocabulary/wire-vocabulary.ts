/** The derived vocabulary every consumer declares, and its change announcements. */
import type { AppConfig } from "../../../config/load";
import type { EndpointsConfig } from "../../../contract";
import {
  deriveExpressVocabulary,
  type ExpressVocabulary,
} from "../../../io/chat/vocabulary/express-vocabulary";
import { ttsAdapterOf } from "../../../io/voice/tts-providers/tts-adapters";

export interface VocabularyWiring {
  /** The renderable vocabulary from the live config, the motion catalog and the adapter's voice spec. */
  vocabulary: () => ExpressVocabulary;
  /** Called whenever the vocabulary may have moved; the socket diffs before it sends. */
  onConfigChange: () => void;
  subscribe: (cb: () => void) => () => void;
  dispose: () => void;
}

/** Owns the vocabulary every consumer declares (the tool schema and the WebSocket client); effective endpoints keep device overrides ahead of disk edits. */
export function wireVocabulary(deps: {
  getConfig: () => AppConfig;
  getEndpoints: () => EndpointsConfig;
  /** The Voice page's provider and model edits land here, not in the disk config. */
  endpointsSettings: { subscribe(cb: () => void): () => void };
  /** Carries the agent motion ids; a change is announced. */
  motionCatalog: {
    agentMotionIds(): readonly string[];
    subscribe(cb: () => void): () => void;
  };
}): VocabularyWiring {
  const { getConfig, getEndpoints, endpointsSettings, motionCatalog } = deps;
  const listeners = new Set<() => void>();
  const announce = (): void => {
    for (const cb of [...listeners]) cb();
  };
  const vocabulary = (): ExpressVocabulary => {
    const endpoints = getEndpoints();
    return deriveExpressVocabulary(
      { ...getConfig(), endpoints },
      ttsAdapterOf(endpoints).voiceSpec({ model: endpoints.tts_model }),
      motionCatalog.agentMotionIds(),
    );
  };

  // The projection is broadcast-synced, so this fires for the settings window's edit too.
  const unsubscribeMotionCatalog = motionCatalog.subscribe(announce);
  const unsubscribeEndpoints = endpointsSettings.subscribe(announce);

  return {
    vocabulary,
    onConfigChange: announce,
    subscribe: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose: () => {
      unsubscribeMotionCatalog();
      unsubscribeEndpoints();
    },
  };
}
