import { describe, expect, it } from "vitest";
import { afterStrollStep, feedCue, IDLE_CUES } from "./cue";

describe("XR cue rules", () => {
  it("plays a cue that arrives during attend", () => {
    const signal = { id: "happy" };
    const cues = feedCue(IDLE_CUES, { kind: "cue", signal }, "attend").state;
    const result = afterStrollStep(cues, { from: "attend", to: "attend", consumed: true });

    expect(result.entered).toBe(true);
    expect(result.play).toEqual({ id: "happy" });
    expect(result.state.pending).toBeNull();
  });

  it("holds a cue through a walk and only plays it on an attend", () => {
    const signal = { id: "happy" };
    const cues = feedCue(IDLE_CUES, { kind: "cue", signal }, "walk").state;
    const walked = afterStrollStep(cues, { from: "walk", to: "walk", consumed: false });

    expect(walked.entered).toBe(false);
    expect(walked.play).toBeUndefined();
    expect(walked.state.pending).toEqual({ id: "happy" });
    expect(walked.state.approach).toBe(true);
  });

  it("resets playback without clearing the pending cue", () => {
    const pending = { id: "happy" };
    const cues = feedCue(IDLE_CUES, { kind: "cue", signal: pending }, "walk").state;

    const walking = feedCue(cues, { kind: "reset" }, "walk");
    expect(walking.play).toBeUndefined();
    expect(walking.state.pending).toEqual({ id: "happy" });

    const sitting = feedCue(cues, { kind: "reset" }, "sit");
    expect(sitting.play).toBeUndefined();

    const dwelling = feedCue(cues, { kind: "reset" }, "dwell");
    expect(dwelling.play).toBeNull();
    expect(dwelling.state.pending).toEqual({ id: "happy" });
  });

  it("releases the pending cue's keep without mutating the input", () => {
    const pending = { id: "happy", keep: true };
    const cues = feedCue(IDLE_CUES, { kind: "cue", signal: pending }, "dwell").state;

    const released = feedCue(cues, { kind: "release" }, "dwell");
    expect(released.state.pending).toEqual({ id: "happy", keep: false });
    expect(released.state.pending).not.toBe(cues.pending);
    expect(cues.pending).toEqual({ id: "happy", keep: true });

    const idle = feedCue(IDLE_CUES, { kind: "release" }, "dwell");
    expect(idle.releaseKept).toBe(true);
  });
});
