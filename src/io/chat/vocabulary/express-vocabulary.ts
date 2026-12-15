/** Derives the express vocabulary from the loaded config, the motion selection and the voice spec. */
import type { AppConfig } from "../../../config/load";
import type { MotionRegistry, VoiceSchema } from "../../../contract";
import {
  type ExpressMotionSettings,
  enabledExpressMotions,
} from "../../../settings/avatar/express-motion-settings";

/** The emotion ids, motion ids, and published voice spec the agent may cue with generate_express. */
export interface ExpressVocabulary {
  emotionIds: string[];
  motionIds: string[];
  voice: { schema: VoiceSchema; id: string } | null;
}

/**
 * Motion keys the agent may trigger via generate_express/motion cues — excludes reactive, ambient,
 * and `broker_publish:false` entries. Every consumer of the vocabulary reads it through here, so they stay in lockstep with the same registry.
 */
export function agentTriggerableMotionIds(motions: MotionRegistry): string[] {
  return Object.entries(motions)
    .filter(
      ([, entry]) =>
        entry.kind !== "reactive" && entry.kind !== "ambient" && entry.broker_publish !== false,
    )
    .map(([id]) => id);
}

/**
 * Pure derivation of the vocabulary from loaded config. emotion ids = registry keys; motion ids
 * = agent-triggerable motion keys (see agentTriggerableMotionIds) narrowed by the user's
 * expression-motion selection — the one seam every vocabulary consumer reads, so the generate_express tool schema and the WebSocket hello always carry the same list. The selection is required, so
 * no caller can publish the unfiltered catalog by leaving it out.
 * `voice` is the adapter's published spec; null when the provider and model take no direction.
 */
export function deriveExpressVocabulary(
  cfg: AppConfig,
  voice: ExpressVocabulary["voice"],
  opts: { expressMotions: ExpressMotionSettings },
): ExpressVocabulary {
  const emotionIds = Object.keys(cfg.emotionRegistry);
  const motionIds = enabledExpressMotions(
    agentTriggerableMotionIds(cfg.motions),
    opts.expressMotions,
  );

  return { emotionIds, motionIds, voice };
}
