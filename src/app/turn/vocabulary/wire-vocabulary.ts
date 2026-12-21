/** The derived vocabulary every consumer declares, and its change announcements. */
import type { AppConfig } from "../../../config/load";
import { ttsProviderOf } from "../../../config/tts-provider";
import type { EndpointsConfig, Posture, VoiceSchema } from "../../../contract";
import {
  deriveExpressVocabulary,
  type ExpressVocabulary,
} from "../../../io/chat/vocabulary/express-vocabulary";
import { motionHoldOf, watchMotionHold } from "../../../io/chat/vocabulary/motion-hold";
import { ttsAdapterOf } from "../../../io/voice/tts-providers/tts-adapters";
import {
  type VoiceSchemaStore,
  voiceSchemaScopeKey,
} from "../../../io/voice/voices/voice-schema-store";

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
  /** This window's server-discovered voice schemas; a schema change republishes the vocabulary. */
  voiceSchemaStore?: Pick<VoiceSchemaStore, "get" | "subscribe">;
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
    voiceSchemaStore,
  } = deps;
  const listeners = new Set<() => void>();
  const announce = (): void => {
    for (const cb of [...listeners]) cb();
  };
  const vocabulary = (): ExpressVocabulary => {
    const endpoints = getEndpoints();
    const adapter = ttsAdapterOf(endpoints);
    const serverVoiceSchema: VoiceSchema | undefined = voiceSchemaStore
      ? (voiceSchemaStore.get(
          voiceSchemaScopeKey({
            provider: ttsProviderOf(endpoints),
            baseUrl: endpoints.tts_base_url,
            model: endpoints.tts_model,
            voicesByModel: adapter.voicesByModel,
            defaultModel: adapter.defaultModel,
          }),
        ) ?? undefined)
      : undefined;
    return deriveExpressVocabulary(
      { ...getConfig(), endpoints },
      adapter.voiceSpec({ model: endpoints.tts_model, serverVoiceSchema }),
      motionCatalog.agentMotionIds(),
      motionHoldOf(getPosture()),
      canResolveEmotion,
    );
  };

  // The projection is broadcast-synced, so this fires for the settings window's edit too.
  const unsubscribeMotionCatalog = motionCatalog.subscribe(announce);
  const unsubscribeEndpoints = endpointsSettings.subscribe(announce);
  const unsubscribePosture = watchMotionHold({ getPosture, onPosture, onChange: announce });
  const unsubscribeVrmLoaded = onVrmLoaded(announce);
  const unsubscribeVoiceSchema = voiceSchemaStore?.subscribe(announce);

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
      unsubscribeVoiceSchema?.();
    },
  };
}
