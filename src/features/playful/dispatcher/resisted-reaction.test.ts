import { describe, expect, it, vi } from "vitest";
import type { EmotionId, ResistibleAction } from "../../../contract";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { MoodEmotion } from "../../../settings/mood/mood-store";
import { createResistedReaction } from "./resisted-reaction";

function setup(opts: { mood?: MoodEmotion | null; marked?: boolean } = {}) {
  const now = 12_000;
  const push = vi.fn<(env: BusEnvelope) => boolean>(() => true);
  const releaseAfterHold = vi.fn();
  const showFace = vi.fn(() => ({ release: vi.fn(), releaseAfterHold }));
  const markResisted = vi.fn(() => opts.marked ?? true);
  const mood = opts.mood === undefined ? "angry" : opts.mood;
  const reaction = createResistedReaction({
    playfulGate: { markResisted },
    bus: { push },
    face: { showFace },
    mood: {
      read: (at) =>
        mood === null
          ? null
          : {
              emotion_id: mood,
              band: "high",
              reason: "test",
              updated_at: 0,
              floor_at: at + 60_000,
            },
    },
    now: () => now,
  });
  return { reaction, push, showFace, releaseAfterHold, markResisted };
}

describe("createResistedReaction", () => {
  it.each<[MoodEmotion | null, EmotionId]>([
    ["angry", "angry"],
    ["sad", "sad"],
    ["embarrassed", "embarrassed"],
    ["happy", "angry"],
    [null, "angry"],
  ])("with mood %s marks the pick, shows the %s face briefly and pushes the trigger", (mood, face) => {
    const h = setup({ mood });

    h.reaction.handleResisted("main#1", "rest");

    expect(h.markResisted).toHaveBeenCalledExactlyOnceWith("main#1", "rest", 12_000);
    expect(h.showFace).toHaveBeenCalledExactlyOnceWith({ id: face });
    expect(h.releaseAfterHold).toHaveBeenCalledOnce();
    expect(h.push).toHaveBeenCalledExactlyOnceWith({
      source: "os_event_watcher",
      event_name: "proactive.ui_resisted",
      ts: 12_000,
      payload: { action: "Rest" },
    });
  });

  it.each<[ResistibleAction, string]>([
    ["step_aside", "Step aside"],
    ["turn-off", "Turn off"],
    ["rest", "Rest"],
    ["reset", "Reset chat"],
  ])("pushes the human menu label for %s", (action, label) => {
    const h = setup();

    h.reaction.handleResisted("main#1", action);

    expect(h.push).toHaveBeenCalledExactlyOnceWith({
      source: "os_event_watcher",
      event_name: "proactive.ui_resisted",
      ts: 12_000,
      payload: { action: label },
    });
  });

  it("does nothing when the gate refuses the resistance", () => {
    const h = setup({ marked: false });

    h.reaction.handleResisted("main#1", "reset");

    expect(h.showFace).not.toHaveBeenCalled();
    expect(h.push).not.toHaveBeenCalled();
  });
});
