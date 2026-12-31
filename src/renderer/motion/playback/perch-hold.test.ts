/**
 * perch-hold.test.ts — pure predicate gating motion requests while a posture is held.
 *
 * The renderer can't be unit-instantiated because real THREE.WebGLRenderer needs a GL
 * context. So held-posture decisions are extracted and tested as pure functions.
 */

import { describe, expect, it } from "vitest";
import type { MotionKind, MotionSignal } from "../../../contract";
import { baselineWhileHeld, pinnedPosture, suppressWhileHeld } from "./perch-hold";

const kinds: Record<string, MotionKind> = {
  happy: "oneshot",
  peek: "state",
  window_sit: "state",
};
const kindOf = (id: string) => kinds[id];
const NONE: ReadonlySet<string> = new Set();

describe("pinnedPosture — a window pin names the clips it admits", () => {
  it("admits the given ids while sitting and none while peeking", () => {
    const admitted = new Set(["tool_sit_pull", "tool_sit_tap"]);
    const sitting = pinnedPosture({ isPerched: () => true, isPeeking: () => false }, admitted);
    const peeking = pinnedPosture({ isPerched: () => false, isPeeking: () => true }, admitted);

    expect(sitting).toEqual({
      posture: "sitting",
      admitted: new Set(["tool_sit_pull", "tool_sit_tap"]),
    });
    expect(peeking).toEqual({ posture: "peeking", admitted: new Set() });
  });
});

describe("suppressWhileHeld — held postures survive incoming motion cues", () => {
  it("suppresses an implicit idle return while any posture is held", () => {
    expect(suppressWhileHeld(null, true, kindOf, NONE)).toBe(true);
  });

  it("suppresses a non-state motion while any posture is held", () => {
    const happy: MotionSignal = { id: "happy" };
    expect(suppressWhileHeld(happy, true, kindOf, NONE)).toBe(true);
  });

  it.each(["peek", "window_sit"])("allows the %s state motion while held", (id) => {
    expect(suppressWhileHeld({ id }, true, kindOf, NONE)).toBe(false);
  });

  it.each([
    null,
    { id: "happy" },
    { id: "peek" },
    { id: "missing" },
  ])("allows %j when no posture is held", (motion) => {
    expect(suppressWhileHeld(motion, false, kindOf, NONE)).toBe(false);
  });

  it("lets through a non-state motion the holder admits and no other", () => {
    const admitted = new Set(["happy"]);
    const suppressed = ["happy", "missing"].map((id) =>
      suppressWhileHeld({ id }, true, kindOf, admitted),
    );
    expect(suppressed).toEqual([false, true]);
  });

  it("suppresses an unregistered motion while held", () => {
    expect(suppressWhileHeld({ id: "missing" }, true, kindOf, NONE)).toBe(true);
  });
});

describe("baselineWhileHeld — VRM reload restores held state motion", () => {
  it("uses the last state motion while a posture is held", () => {
    expect(baselineWhileHeld(true, { id: "window_sit" }, "idle")).toEqual({ id: "window_sit" });
  });

  it("keeps the remembered state motion's mirror while a posture is held", () => {
    expect(baselineWhileHeld(true, { id: "peek", mirror: true }, "idle")).toEqual({
      id: "peek",
      mirror: true,
    });
  });

  it("uses the baseline without a remembered state motion", () => {
    expect(baselineWhileHeld(true, null, "idle")).toEqual({ id: "idle" });
  });

  it("uses the baseline when no posture is held", () => {
    expect(baselineWhileHeld(false, { id: "peek", mirror: true }, "idle")).toEqual({ id: "idle" });
  });
});
