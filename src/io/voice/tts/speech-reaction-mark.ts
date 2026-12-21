/** Maps a sentence's Express cue to a Reaction mark on emotion change or sheepish motion. */
import type { ExpressArgs, ReactionMarkId } from "../../../contract";

const EMOTION_TO_MARK: Readonly<Record<string, ReactionMarkId>> = {
  angry: "anger",
  surprised: "exclamation",
  curious: "question",
  thinking: "ellipsis",
  embarrassed: "blush",
  sleepy: "zzz",
};

export function pickSpeechReactionMark(
  cue: ExpressArgs | null,
  prevEmotion: string | null,
): { mark: ReactionMarkId | null; nextEmotion: string | null } {
  const emotion = cue?.emotion_id ?? null;
  const emotionMark =
    emotion !== null && Object.hasOwn(EMOTION_TO_MARK, emotion)
      ? EMOTION_TO_MARK[emotion]
      : undefined;
  if (emotionMark !== undefined) {
    return {
      mark: emotion !== prevEmotion ? emotionMark : null,
      nextEmotion: emotion,
    };
  }
  if (cue?.motion_id === "sheepish") {
    return { mark: "sweat", nextEmotion: emotion };
  }
  return { mark: null, nextEmotion: emotion };
}
