// The client's vocabulary, and the gate that keeps a generate_express cue inside it.
import { readableSchema, type VoiceSchema, voiceFault } from "./voice-schema.js";

export type Vocabulary = {
  emotionIds: string[];
  motionIds: string[];
  motionHold: "sitting" | "peeking" | null;
  voiceSchema: VoiceSchema | null;
  voiceSpecId: string | null;
};

export const EXPRESS_STRENGTHS = ["low", "medium", "high"] as const;

export type Cue = {
  emotion_id?: string;
  strength?: (typeof EXPRESS_STRENGTHS)[number];
  motion_id?: string;
  voice?: Record<string, unknown>;
  voice_spec_id?: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isStrength = (value: unknown): value is (typeof EXPRESS_STRENGTHS)[number] =>
  typeof value === "string" && (EXPRESS_STRENGTHS as readonly string[]).includes(value);

/** What a hello or `vocabulary` frame declared; anything malformed reads as empty. */
export function vocabularyOf(payload: unknown): Vocabulary {
  const data = isRecord(payload) ? payload : {};
  const ids = (key: string) =>
    Array.isArray(data[key]) ? (data[key] as unknown[]).filter((id): id is string => typeof id === "string" && !!id.trim()) : [];
  const voiceSpecId = typeof data.voice_spec_id === "string" ? data.voice_spec_id : null;
  const voiceSchema = voiceSpecId === null ? null : readableSchema(data.voice_schema);
  const motionHold =
    data.motion_hold === "sitting" || data.motion_hold === "peeking" ? data.motion_hold : null;
  return {
    emotionIds: ids("emotion_ids"),
    motionIds: ids("motion_ids"),
    motionHold,
    voiceSchema,
    voiceSpecId: voiceSchema ? voiceSpecId : null,
  };
}

/** The cue with every value the client cannot render dropped, a warning for each drop, and the voice schema when a voice was dropped. */
export function gateCue(
  args: Record<string, unknown>,
  vocabulary: Vocabulary,
): { cue: Cue; warnings: string[]; voiceSchema?: VoiceSchema } {
  const warnings: string[] = [];
  const cue: Cue = {};
  const text = (key: string) => (typeof args[key] === "string" ? (args[key] as string) : undefined);
  const emotionId = text("emotion_id");
  if (emotionId !== undefined) {
    if (vocabulary.emotionIds.includes(emotionId)) cue.emotion_id = emotionId;
    else warnings.push(`emotion_id '${emotionId}' not in live vocabulary (dropped)`);
  }
  const motionId = text("motion_id");
  if (motionId !== undefined) {
    if (vocabulary.motionHold !== null) {
      warnings.push(`motion_id '${motionId}' dropped: the body holds its ${vocabulary.motionHold} pose`);
    } else if (vocabulary.motionIds.includes(motionId)) cue.motion_id = motionId;
    else warnings.push(`motion_id '${motionId}' not in live vocabulary (dropped)`);
  }
  if (Object.hasOwn(args, "strength")) {
    const strength = args.strength;
    if (cue.emotion_id === undefined) {
      warnings.push("strength needs an emotion_id in the same cue (dropped)");
    } else if (isStrength(strength)) {
      cue.strength = strength;
    } else {
      warnings.push(`strength '${String(strength)}' is not low, medium or high (dropped)`);
    }
  }
  let voiceSchema: VoiceSchema | undefined;
  if (Object.hasOwn(args, "voice")) {
    if (!vocabulary.voiceSchema) {
      warnings.push("voice is not offered by the live vocabulary (dropped)");
    } else {
      const fault = voiceFault(vocabulary.voiceSchema, args.voice);
      if (fault) {
        warnings.push(`${fault} (dropped)`);
        voiceSchema = vocabulary.voiceSchema;
      } else {
        cue.voice = args.voice as Record<string, unknown>;
        if (vocabulary.voiceSpecId !== null) cue.voice_spec_id = vocabulary.voiceSpecId;
      }
    }
  }
  return { cue, warnings, ...(voiceSchema ? { voiceSchema } : {}) };
}
