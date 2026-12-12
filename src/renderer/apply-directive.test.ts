/**
 * apply-directive.test.ts — render rules + hold-on-null semantics for Renderer.applyDirective.
 *
 * These tests ARE the source of truth for the render rules + hold-on-null semantics that
 * applyDirective must obey when routing a ControlEnvelope into showFace / playMotion:
 *  - render rule 1: emotion present → showFace (and its lease out); ABSENT → hold previous.
 *  - render rule 2: motion present → registry lookup + play; ABSENT or null → idle.
 *  - hold-on-null: `emotion === null` OR absent → no showFace call, null result; only an
 *    explicit `{id:"neutral"}` transitions to neutral.
 *
 * `speech_text` / `rich_content` are NOT this routing layer's
 * concern (other tracks) — routeDirective must touch only the emotion + motion render channels.
 *
 * Pure routing: no real VRM / GPU. showFace & playMotion are vi.fn() spies.
 */

import { describe, expect, it, vi } from "vitest";
import type { ControlEnvelope, EmotionSignal, MotionSignal } from "../contract";
import { routeDirective } from "./apply-directive";
import type { FaceLease } from "./expression/face-leases";

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Build a spy pair + a route() bound to them. */
function makeHarness() {
  const lease: FaceLease = { release: vi.fn(), releaseAfterHold: vi.fn() };
  const showFace = vi.fn<(e: EmotionSignal) => FaceLease>(() => lease);
  const playMotion = vi.fn<(m: MotionSignal | null) => void>();
  const route = (env: ControlEnvelope): FaceLease | null =>
    routeDirective(env, { showFace, playMotion });
  return { lease, showFace, playMotion, route };
}

/** Minimal envelope — speech_text is required by the type but irrelevant to routing. */
function env(partial: Partial<ControlEnvelope>): ControlEnvelope {
  return { speech_text: "", ...partial };
}

const HAPPY: EmotionSignal = { id: "happy" };
const NEUTRAL: EmotionSignal = { id: "neutral" };
const WAVE: MotionSignal = { id: "happy" };

// ─────────────────────────────────────────────────────────────────────────────
// Emotion routing (contract §3 rule 1 + §1 line 84)
// ─────────────────────────────────────────────────────────────────────────────

describe("routeDirective — emotion channel", () => {
  it("emotion present (non-null) → showFace called with the exact signal, and its lease returned", () => {
    const { lease, showFace, route } = makeHarness();
    const face = route(env({ emotion: HAPPY }));
    expect(showFace).toHaveBeenCalledTimes(1);
    expect(showFace).toHaveBeenCalledWith(HAPPY);
    expect(face).toBe(lease);
  });

  it("explicit {id:'neutral'} → forwarded verbatim (only this transitions to neutral)", () => {
    const { showFace, route } = makeHarness();
    route(env({ emotion: NEUTRAL }));
    expect(showFace).toHaveBeenCalledWith(NEUTRAL);
  });

  it("emotion ABSENT → hold previous: showFace is NOT called and the result is null", () => {
    // §1 line 84: absent → NO-OP hold. Cleanest hold = no expression change at all.
    const { showFace, route } = makeHarness();
    expect(route(env({ motion: WAVE }))).toBeNull();
    expect(showFace).not.toHaveBeenCalled();
  });

  it("emotion present-but-null → hold: showFace is NOT called and the result is null", () => {
    // §1 line 84: null → NO-OP hold, same observable behavior as absent.
    const { showFace, route } = makeHarness();
    expect(route(env({ emotion: null }))).toBeNull();
    expect(showFace).not.toHaveBeenCalled();
  });

  it("unregistered / unknown emotion id is forwarded untouched (resolver owns fallback, not routing)", () => {
    const { showFace, route } = makeHarness();
    const weird = { id: "made_up_emotion" } as unknown as EmotionSignal;
    route(env({ emotion: weird }));
    expect(showFace).toHaveBeenCalledWith(weird);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Motion routing (contract §3 rule 2)
// ─────────────────────────────────────────────────────────────────────────────

describe("routeDirective — motion channel", () => {
  it("motion present → playMotion called with the exact signal", () => {
    const { playMotion, route } = makeHarness();
    route(env({ motion: WAVE }));
    expect(playMotion).toHaveBeenCalledTimes(1);
    expect(playMotion).toHaveBeenCalledWith(WAVE);
  });

  it("motion ABSENT → return to idle: playMotion(null)", () => {
    // §3 rule 2: absent → idle (active return, unlike emotion's passive hold).
    const { playMotion, route } = makeHarness();
    route(env({ emotion: HAPPY }));
    expect(playMotion).toHaveBeenCalledTimes(1);
    expect(playMotion).toHaveBeenCalledWith(null);
  });

  it("motion explicitly null → return to idle: playMotion(null)", () => {
    const { playMotion, route } = makeHarness();
    route(env({ motion: null }));
    expect(playMotion).toHaveBeenCalledTimes(1);
    expect(playMotion).toHaveBeenCalledWith(null);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Combined cases (the four quadrants of presence)
// ─────────────────────────────────────────────────────────────────────────────

describe("routeDirective — combined", () => {
  it("both present → both channels fire with their signals", () => {
    const { showFace, playMotion, route } = makeHarness();
    route(env({ emotion: HAPPY, motion: WAVE }));
    expect(showFace).toHaveBeenCalledWith(HAPPY);
    expect(playMotion).toHaveBeenCalledWith(WAVE);
  });

  it("neither present → hold expression (no showFace) + idle (playMotion null)", () => {
    const { showFace, playMotion, route } = makeHarness();
    route(env({}));
    expect(showFace).not.toHaveBeenCalled();
    expect(playMotion).toHaveBeenCalledTimes(1);
    expect(playMotion).toHaveBeenCalledWith(null);
  });

  it("emotion only → showFace fires, motion returns to idle", () => {
    const { showFace, playMotion, route } = makeHarness();
    route(env({ emotion: HAPPY }));
    expect(showFace).toHaveBeenCalledWith(HAPPY);
    expect(playMotion).toHaveBeenCalledWith(null);
  });

  it("motion only → playMotion fires, expression held (no showFace)", () => {
    const { showFace, playMotion, route } = makeHarness();
    route(env({ motion: WAVE }));
    expect(playMotion).toHaveBeenCalledWith(WAVE);
    expect(showFace).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Out-of-scope fields must NOT leak into the render channels (§3 rules 3–6)
// ─────────────────────────────────────────────────────────────────────────────

describe("routeDirective — ignores non-render fields", () => {
  it("speech_text does not affect routing", () => {
    const { showFace, playMotion, route } = makeHarness();
    route(
      env({
        speech_text: "hello there",
        emotion: HAPPY,
        motion: WAVE,
      }),
    );
    // Only the render channels are driven, and only by emotion/motion.
    expect(showFace).toHaveBeenCalledTimes(1);
    expect(showFace).toHaveBeenCalledWith(HAPPY);
    expect(playMotion).toHaveBeenCalledTimes(1);
    expect(playMotion).toHaveBeenCalledWith(WAVE);
  });
});
