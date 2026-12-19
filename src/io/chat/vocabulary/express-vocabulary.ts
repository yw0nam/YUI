/** Derives the express vocabulary from the loaded config, the motion catalog and the voice spec. */
import type { AppConfig } from "../../../config/load";
import type { VoiceSchema } from "../../../contract";
import type { MotionHold } from "./motion-hold";

/** The emotion ids, motion ids, and published voice spec the agent may cue with generate_express. */
export interface ExpressVocabulary {
  emotionIds: string[];
  motionIds: string[];
  /** "sitting" or "peeking" while the body holds a pose that drops motion_id; null when free. */
  motionHold: MotionHold | null;
  voice: { schema: VoiceSchema; id: string } | null;
}

/**
 * Pure derivation of the vocabulary from loaded config. emotion ids = the registry keys the
 * loaded body can resolve; motion ids = the projected agent motion ids the catalog hands it;
 * motionHold = the posture's held pose. This is the one seam every vocabulary consumer reads, so
 * the generate_express tool schema and the WebSocket hello always carry the same lists.
 * `voice` is the adapter's published spec; null when the provider and model take no direction.
 */
export function deriveExpressVocabulary(
  cfg: AppConfig,
  voice: ExpressVocabulary["voice"],
  motionIds: readonly string[],
  motionHold: MotionHold | null = null,
  canResolveEmotion: (id: string) => boolean = () => true,
): ExpressVocabulary {
  const emotionIds = Object.keys(cfg.emotionRegistry).filter((id) => canResolveEmotion(id));
  return { emotionIds, motionIds: [...motionIds], motionHold, voice };
}
