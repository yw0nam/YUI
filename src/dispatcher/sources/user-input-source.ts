/**
 * user_input_source — normalizes user input into bus envelopes.
 *
 * Produces:
 *  - user.text_submitted  — keyboard chat submit (tier2, dnd_override=true).
 *  - user.voice_segment_ready — STT text from VAD pipeline (tier2, dnd_override=true).
 * Both events carry the utterance in payload.text; a help-button submit also names its guide, and a
 * chat submit the Threads the user attached and the Skill command it ran.
 */

import type {
  AttachedFileContext,
  AttachedThread,
  GuideKey,
  SkillTurn,
  TriggerMeta,
} from "../../contract";
import type { UserTurnRouted } from "../../io/bridge/settings-bridge";
import type { BusEnvelope, EventBus } from "../core/event-bus";

export interface UserInputSource {
  /**
   * Chat submit → bus push. Pushes when text is non-empty OR ≥1 image or Thread is attached.
   * A routed message carries the unified chat window's send id, so every preset records the same user entry and reports done for it.
   * A Skill command's message pushes with its skill, its text alone or empty.
   */
  submit(
    text: string,
    images?: string[],
    routed?: { mention?: TriggerMeta["mention"]; sendId: string; via?: UserTurnRouted["via"] },
    threads?: AttachedThread[],
    skill?: SkillTurn,
    filesAttached?: AttachedFileContext[],
  ): void;
  /** Help-button submit: the request text plus the guide that answers it → bus push, as a text turn. */
  submitGuide(guide: GuideKey, text: string): void;
  /** Voice text from STT → bus push with payload.text, and the attached Threads when any. Empty text is ignored. */
  submitVoice(text: string, threads?: AttachedThread[]): void;
}

export function createUserInputSource(bus: EventBus): UserInputSource {
  return {
    submit(text, images, routed, threads, skill, filesAttached) {
      const trimmed = text.trim();
      if (
        trimmed.length === 0 &&
        !images?.length &&
        !threads?.length &&
        !skill &&
        !filesAttached?.length
      )
        return;
      const env: BusEnvelope = {
        source: "user_input_source",
        event_name: "user.text_submitted",
        ts: Date.now(),
        payload: {
          text: trimmed,
          ...(images?.length ? { images } : {}),
          ...(routed
            ? {
                send_id: routed.sendId,
                ...(routed.mention ? { mention: routed.mention } : {}),
                ...(routed.via ? { via: routed.via } : {}),
              }
            : {}),
          ...(threads?.length ? { threads_attached: threads } : {}),
          ...(skill ? { skill } : {}),
          ...(filesAttached?.length ? { files_attached: filesAttached } : {}),
        },
        dnd_override: true,
      };
      bus.push(env);
    },

    submitGuide(guide, text) {
      const trimmed = text.trim();
      if (trimmed.length === 0) return;
      bus.push({
        source: "user_input_source",
        event_name: "user.text_submitted",
        ts: Date.now(),
        payload: { text: trimmed, guide },
        dnd_override: true,
      });
    },

    submitVoice(text, threads) {
      const trimmed = text.trim();
      if (trimmed.length === 0) return;
      const env: BusEnvelope = {
        source: "user_input_source",
        event_name: "user.voice_segment_ready",
        ts: Date.now(),
        payload: { text: trimmed, ...(threads?.length ? { threads_attached: threads } : {}) },
        dnd_override: true,
      };
      bus.push(env);
    },
  };
}
