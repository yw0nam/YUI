/** The derived vocabulary every consumer declares, and its change announcements. */
import type { AppConfig } from "../../../config/load";
import type { EndpointsConfig, Posture } from "../../../contract";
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
  /** Current posture; sitting or peeking publishes motion_hold. */
  getPosture: () => Posture;
  /** Announces each posture change; a change of hold republishes the vocabulary. */
  onPosture: (listener: (posture: Posture) => void) => () => void;
  /** Whether the loaded body can show this emotion id right now. */
  canResolveEmotion: (id: string) => boolean;
  /** Announces each finished VRM load; the emotion ids follow the loaded body. */
  onVrmLoaded: (cb: () => void) => () => void;
}): VocabularyWiring {
  const {
    getConfig,
    getEndpoints,
    endpointsSettings,
    motionCatalog,
    getPosture,
    onPosture,
    canResolveEmotion,
    onVrmLoaded,
  } = deps;
  const listeners = new Set<() => void>();
  const announce = (): void => {
    for (const cb of [...listeners]) cb();
  };
  const holdOf = (posture: Posture): ExpressVocabulary["motionHold"] =>
    posture.state === "sitting" || posture.state === "peeking" ? posture.state : null;
  const vocabulary = (): ExpressVocabulary => {
    const endpoints = getEndpoints();
    return deriveExpressVocabulary(
      { ...getConfig(), endpoints },
      ttsAdapterOf(endpoints).voiceSpec({ model: endpoints.tts_model }),
      motionCatalog.agentMotionIds(),
      holdOf(getPosture()),
      canResolveEmotion,
    );
  };

  let held = holdOf(getPosture());
  const onPostureChange = (posture: Posture): void => {
    const next = holdOf(posture);
    if (next === held) return;
    held = next;
    announce();
  };

  // The projection is broadcast-synced, so this fires for the settings window's edit too.
  const unsubscribeMotionCatalog = motionCatalog.subscribe(announce);
  const unsubscribeEndpoints = endpointsSettings.subscribe(announce);
  const unsubscribePosture = onPosture(onPostureChange);
  const unsubscribeVrmLoaded = onVrmLoaded(announce);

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
      unsubscribePosture();
      unsubscribeVrmLoaded();
    },
  };
}
