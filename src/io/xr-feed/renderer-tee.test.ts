import { describe, expect, it } from "vitest";
import type { GazeKnobs } from "../../config/validators/avatar/types";
import type { ControlEnvelope } from "../../contract";
import type { Renderer } from "../../renderer";
import { type FeedFrame, parseFeedFrame } from "./feed-frame";
import { createRendererTee } from "./renderer-tee";

/** The WebGL boundary: records every renderer call the tee forwards. */
function fakeRenderer() {
  const calls: unknown[][] = [];
  const record = (name: string) => {
    return (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  };
  return {
    calls,
    applyDirective: record("applyDirective"),
    setEmotion: record("setEmotion"),
    easeEmotionToNeutral: record("easeEmotionToNeutral"),
    playMotion: record("playMotion"),
    releaseKeptMotion: record("releaseKeptMotion"),
    setMouthOpen: record("setMouthOpen"),
    stopMouth: record("stopMouth"),
    setGaze: record("setGaze"),
  };
}

describe("createRendererTee", () => {
  it("forwards the expression and speech calls in order and publishes their frames", () => {
    const renderer = fakeRenderer();
    const frames: FeedFrame[] = [];
    const clock = { ms: 0 };
    const tee = createRendererTee(
      renderer as unknown as Renderer,
      (frame) => frames.push(frame),
      () => clock.ms,
    );
    const envelope: ControlEnvelope = { speech_text: "hello", emotion: { id: "happy" } };

    tee.applyDirective(envelope);
    tee.setEmotion(null);
    clock.ms = 0;
    tee.setMouthOpen(0.4);
    clock.ms = 10;
    tee.setMouthOpen(0.5);
    clock.ms = 40;
    tee.setMouthOpen(0.6);
    clock.ms = 41;
    tee.setMouthOpen(0);
    clock.ms = 42;
    tee.stopMouth();
    tee.easeEmotionToNeutral(500);
    tee.releaseKeptMotion();
    tee.playMotion(null);

    expect(frames).toEqual([
      { kind: "directive", envelope },
      { kind: "emotion", signal: null },
      { kind: "mouth", value: 0.4 },
      { kind: "mouth", value: 0.6 },
      { kind: "mouth_stop" },
      { kind: "ease_neutral", duration_ms: 500 },
      { kind: "release_kept" },
      { kind: "motion", signal: null },
    ]);
    expect(renderer.calls).toEqual([
      ["applyDirective", envelope],
      ["setEmotion", null],
      ["setMouthOpen", 0.4],
      ["setMouthOpen", 0.5],
      ["setMouthOpen", 0.6],
      ["setMouthOpen", 0],
      ["stopMouth"],
      ["easeEmotionToNeutral", 500],
      ["releaseKeptMotion"],
      ["playMotion", null],
    ]);
  });

  it("passes setGaze to the renderer and publishes no frame for it", () => {
    const renderer = fakeRenderer();
    const frames: FeedFrame[] = [];
    const gaze = {} as GazeKnobs;
    const tee = createRendererTee(
      renderer as unknown as Renderer,
      (frame) => frames.push(frame),
      () => 0,
    );

    tee.setMouthOpen(0.4);
    tee.setGaze(gaze);

    expect(renderer.calls).toEqual([
      ["setMouthOpen", 0.4],
      ["setGaze", gaze],
    ]);
    expect(frames).toEqual([{ kind: "mouth", value: 0.4 }]);
  });
});

describe("parseFeedFrame", () => {
  it.each([
    [
      { kind: "mouth", value: 0.5 },
      { kind: "mouth", value: 0.5 },
    ],
    [{ kind: "nope" }, null],
    ["text", null],
  ])("parseFeedFrame(%j) returns %j", (value, expected) => {
    expect(parseFeedFrame(value)).toEqual(expected);
  });
});
