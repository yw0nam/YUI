/** Wraps a Renderer so its speech and expression calls also publish viewer feed frames. */
import type { ControlEnvelope } from "../../contract";
import type { Renderer } from "../../renderer";
import type { FeedFrame } from "./feed-frame";

// 33 ms: one frame at 30 Hz, the mouth feed's cap.
const MOUTH_FRAME_MS = 33;

export function createRendererTee(
  renderer: Renderer,
  publish: (frame: FeedFrame) => void,
  now: () => number = () => performance.now(),
): Renderer {
  let lastMouthAt: number | null = null;
  return {
    ...renderer,
    applyDirective(envelope) {
      renderer.applyDirective(envelope);
      // The viewer drives only emotion and motion; the reply's speech text stays on the Mac.
      const forwarded: ControlEnvelope = { speech_text: "" };
      if (envelope.emotion !== undefined) forwarded.emotion = envelope.emotion;
      if (envelope.motion !== undefined) forwarded.motion = envelope.motion;
      publish({ kind: "directive", envelope: forwarded });
    },
    setEmotion(signal) {
      renderer.setEmotion(signal);
      publish({ kind: "emotion", signal });
    },
    easeEmotionToNeutral(durationMs) {
      renderer.easeEmotionToNeutral(durationMs);
      publish({ kind: "ease_neutral", duration_ms: durationMs ?? null });
    },
    playMotion(signal) {
      renderer.playMotion(signal);
      publish({ kind: "motion", signal });
    },
    releaseKeptMotion() {
      renderer.releaseKeptMotion();
      publish({ kind: "release_kept" });
    },
    setMouthOpen(value) {
      renderer.setMouthOpen(value);
      const at = now();
      if (lastMouthAt !== null && at - lastMouthAt < MOUTH_FRAME_MS) return;
      lastMouthAt = at;
      publish({ kind: "mouth", value });
    },
    stopMouth() {
      renderer.stopMouth();
      publish({ kind: "mouth_stop" });
    },
  };
}
