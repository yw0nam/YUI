/** set_mood: sets this character's lasting Mood, or clears it. */

import {
  MOOD_EMOTIONS,
  MOOD_INTENSITIES,
  type MoodEmotion,
  type MoodIntensity,
  type MoodStore,
} from "../../../settings/mood/mood-store";
import { WHY_LENGTH } from "../../../settings/relations/relations-store";
import { oneLine } from "../one-line";
import { type ClientTool, TURN_STOPPED } from "./client-tools";

const DESCRIPTION =
  "Set your lasting Mood when the talk leaves a feeling that outlasts this reply. " +
  "Joy at good news, sadness at a loss, hurt at an insult. Once per reply, with intensity and reason. It lasts from minutes to hours and fades by itself, " +
  "and a new Mood replaces the old. Send emotion_id null, and nothing else, to clear it.";

/** The beat-only ids, which never become a lasting Mood. */
const BEATS = ["surprised", "thinking", "curious"];

/** Turns whose committed call is kept, so overlapping WebSocket turns stay apart. */
const TURNS_KEPT = 8;

type Checked =
  | { emotion_id: null }
  | { emotion_id: MoodEmotion; intensity: MoodIntensity; reason: string };

/** The call's arguments, normalised, or the refusal string. */
function check(args: Record<string, unknown>): Checked | string {
  const { emotion_id, intensity, reason } = args;
  if (emotion_id === null) {
    if (Object.keys(args).length > 1) return "error: emotion_id null takes no other field";
    return { emotion_id: null };
  }
  if (typeof emotion_id === "string" && BEATS.includes(emotion_id)) {
    return `error: ${emotion_id} is a beat, not a lasting mood`;
  }
  if (emotion_id === "neutral") return "error: use emotion_id null to clear";
  if (!MOOD_EMOTIONS.includes(emotion_id as MoodEmotion)) return "error: invalid field emotion_id";
  if (!MOOD_INTENSITIES.includes(intensity as MoodIntensity)) {
    return "error: invalid field intensity";
  }
  if (typeof reason !== "string") return "error: invalid field reason";
  const line = oneLine(reason);
  if (line === "") return "error: invalid field reason";
  for (const key of Object.keys(args)) {
    if (key !== "emotion_id" && key !== "intensity" && key !== "reason") {
      return `error: unknown field ${key}`;
    }
  }
  return {
    emotion_id: emotion_id as MoodEmotion,
    intensity: intensity as MoodIntensity,
    reason: line.slice(0, WHY_LENGTH),
  };
}

export function createSetMoodTool(deps: {
  store: Pick<MoodStore, "set" | "clear">;
  /** The Mood switch, read when a call runs. */
  enabled?: () => boolean;
  now?: () => number;
}): ClientTool {
  const now = deps.now ?? Date.now;
  const enabled = deps.enabled ?? (() => true);
  const committed = new Map<string, { signature: string; result: string }>();

  return {
    name: "set_mood",
    definition: {
      type: "function" as const,
      function: {
        name: "set_mood",
        description: DESCRIPTION,
        parameters: {
          type: "object" as const,
          properties: {
            emotion_id: {
              type: ["string", "null"],
              enum: [...MOOD_EMOTIONS, null],
              description: "The lasting emotion, or null to clear the Mood.",
            },
            intensity: { type: "string", enum: [...MOOD_INTENSITIES] },
            reason: {
              type: "string",
              maxLength: WHY_LENGTH,
              description: "what caused it, shown to the user in the settings",
            },
          },
          additionalProperties: false as const,
          required: ["emotion_id"],
        },
      },
    },
    waitMs: 2000,
    switch: { id: "mood", on: enabled },
    panel: "none",
    execute: async (args, signal, call) => {
      if (!enabled()) return "error: mood is off";
      if (signal?.aborted) return TURN_STOPPED;
      const checked = check(args);
      if (typeof checked === "string") return checked;
      const turn = call?.turnId ?? "";
      const signature =
        checked.emotion_id === null
          ? JSON.stringify([null])
          : JSON.stringify([checked.emotion_id, checked.intensity, checked.reason]);
      const first = committed.get(turn);
      if (first)
        return first.signature === signature ? first.result : "ignored: mood already set this turn";
      let result: string;
      if (checked.emotion_id === null) {
        deps.store.clear();
        result = "neutral";
      } else {
        const { band } = deps.store.set(
          {
            emotion_id: checked.emotion_id,
            intensity: checked.intensity,
            reason: checked.reason,
          },
          now(),
        );
        result = `${checked.emotion_id} (${band})`;
      }
      committed.set(turn, { signature, result });
      if (committed.size > TURNS_KEPT) committed.delete(committed.keys().next().value as string);
      return result;
    },
  };
}
