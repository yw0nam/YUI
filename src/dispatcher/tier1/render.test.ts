import { describe, expect, it, vi } from "vitest";
import type { PeekConfig } from "../../config/validators/avatar/types";
import type { ControlEnvelope } from "../../contract";
import type { FaceLease, RenderMotionSignal } from "../../renderer";
import type { BusEnvelope } from "../core/event-bus";
import { createTier1Render, type Tier1RenderDeps } from "./render";

const PEEK_CONFIG: PeekConfig = {
  side_out_frac: 0.28,
  side_in_frac: 0.23,
  inset_frac: 0.12,
  mirror_side: "right",
};

const noopLog: Tier1RenderDeps["log"] = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

function harness(opts: { dropsMotion?: boolean } = {}) {
  let current: { id: string; vrma_path: string; kind: "oneshot" } | null = null;
  const applyDirective = vi.fn((env: ControlEnvelope): FaceLease | null => {
    if (!opts.dropsMotion && env.motion) {
      current = {
        id: env.motion.id,
        vrma_path: `/motions/${env.motion.id}.vrma`,
        kind: "oneshot",
      };
    }
    return env.emotion ? ({ release: vi.fn(), releaseAfterHold: vi.fn() } as FaceLease) : null;
  });
  const renderer: Tier1RenderDeps["renderer"] = {
    applyDirective,
    setPerchTarget: vi.fn(),
    setPeekTarget: vi.fn(),
    playMotion: vi.fn((_motion: RenderMotionSignal | null) => null),
    getCurrentMotion: () => current,
  };
  const render = createTier1Render({
    renderer,
    peekConfig: () => PEEK_CONFIG,
    log: noopLog,
  });
  return { render, applyDirective };
}

function env(over: Partial<BusEnvelope> & Pick<BusEnvelope, "event_name">): BusEnvelope {
  return { source: "os_event_watcher", ts: 1_000, ...over };
}

describe("createTier1Render — realized reactions", () => {
  it("returns the face shown and the motion started for a region tap", () => {
    const h = harness();

    const realized = h.render.render(
      env({
        event_name: "user.tap_region",
        payload: { motion_id: "shy", emotion_id: "embarrassed" },
      }),
    );

    expect(realized).toEqual({ face: "embarrassed", motion: "shy" });
  });

  it("omits the motion when a held posture drops it and still reports the face", () => {
    const h = harness({ dropsMotion: true });

    const realized = h.render.render(
      env({
        event_name: "user.tap_region",
        payload: { motion_id: "shy", emotion_id: "relaxed" },
      }),
    );

    expect(realized).toEqual({ face: "relaxed" });
  });

  it("carries the pat's realized face and motion from its start to its end", () => {
    const h = harness();

    const started = h.render.render(
      env({
        event_name: "user.pat_start",
        ts: 1_000,
        payload: { motion_id: "head_pat", emotion_id: "relaxed" },
      }),
    );
    expect(started).toEqual({ face: "relaxed", motion: "head_pat" });

    const ended = h.render.render(env({ event_name: "user.pat_end", ts: 2_000 }));
    expect(ended).toEqual({ face: "relaxed", motion: "head_pat" });

    const next = h.render.render(env({ event_name: "user.pat_end", ts: 3_000 }));
    expect(next).toEqual({});
  });

  it("returns an empty record for an event that renders nothing", () => {
    const h = harness();

    expect(h.render.render(env({ event_name: "user.tap" }))).toEqual({});
  });
});

describe("createTier1Render — reaction marks", () => {
  it.each([
    [
      "user.tap_region",
      { motion_id: "shy", emotion_id: "embarrassed", mark: "blush" },
      { speech_text: "", motion: { id: "shy" }, emotion: { id: "embarrassed" }, mark: "blush" },
    ],
    [
      "user.pat_start",
      { motion_id: "head_pat", emotion_id: "relaxed", mark: "note" },
      { speech_text: "", motion: { id: "head_pat" }, emotion: { id: "relaxed" }, mark: "note" },
    ],
    ["user.tap_spam", { mark: "anger" }, { speech_text: "", mark: "anger" }],
  ] as const)("forwards %s mark to applyDirective", (event_name, payload, expected) => {
    const h = harness();

    h.render.render(env({ event_name, payload }));

    expect(h.applyDirective).toHaveBeenCalledWith(expected);
  });
});
