import { describe, expect, it, vi } from "vitest";

const { log } = vi.hoisted(() => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../logger", () => ({ createLogger: () => log }));

import type { TapConfig } from "../../../config/validators/avatar/types";
import type { Closeness, SignalGroup } from "../../../contract";
import type { BusEnvelope, EventBus } from "../../core/event-bus";
import { SIGNAL_ENVELOPE } from "../../test-helpers";
import { createTapSource, type TapPoints } from "./tap-source";

const config: TapConfig = {
  spam_count: 4,
  spam_window_ms: 3_000,
  region_radius_frac: 0.18,
  region_motions: { head: "head_pat", chest: "shy", hips: "flustered" },
  bored_cue: {
    label: "wants attention",
    context: "The user is poking repeatedly.",
  },
  touch_cue_cooldown_ms: 60_000,
  touch_emotion_hold_ms: 4_000,
  pat_hold_ms: 300,
};

function harness(
  points: TapPoints | null = null,
  drainSignals: (() => SignalGroup[]) | undefined = undefined,
  currentMotion:
    | { id: string; vrma_path: string }
    | null
    | (() => { id: string; vrma_path: string } | null) = null,
  configOverride: TapConfig = config,
  getCloseness: () => Closeness = () => "neutral",
  pressWoke?: () => boolean,
) {
  const pushed: BusEnvelope[] = [];
  const bus = {
    push: vi.fn((env: BusEnvelope) => {
      pushed.push(env);
      return true;
    }),
  } as Pick<EventBus, "push">;
  const renderer = {
    getTapPoints: vi.fn(() => points),
    getCurrentMotion: vi.fn(() =>
      typeof currentMotion === "function" ? currentMotion() : currentMotion,
    ),
  };
  let time = 1_000;
  const source = createTapSource({
    bus,
    renderer,
    config: configOverride,
    getCloseness,
    now: () => time,
    drainSignals,
    pressWoke,
  });
  return { source, pushed, renderer, setTime: (next: number) => (time = next) };
}

function bothRegionsPoints(): TapPoints {
  return { head: null, chest: { x: 50, y: 60 }, hips: { x: 50, y: 120 }, charHpx: 200 };
}

function headPoints(): TapPoints {
  return { head: { x: 50, y: 20 }, chest: { x: 50, y: 60 }, hips: { x: 50, y: 120 }, charHpx: 200 };
}

function patConfig(): TapConfig {
  return {
    ...config,
    region_emotions: { head: "relaxed" },
    region_cues: { head: { label: "head patted" } },
  };
}

function touchConfig(): TapConfig {
  return {
    ...config,
    region_cues: {
      chest: { label: "chest poked", context: "The user just poked my chest." },
      hips: { label: "butt poked", context: "The user just poked my butt." },
    },
  };
}

function closenessConfig(): TapConfig {
  return {
    ...config,
    region_motions: { head: "head_pat", chest: "body_tap", hips: "body_tap" },
    region_emotions: { head: "relaxed", chest: "embarrassed", hips: "embarrassed" },
    closeness_motions: {
      head_pat: { closer: "head_pat_closer", distant: "head_pat_distant" },
      body_tap: { closer: "body_tap_closer", distant: "body_tap_distant" },
    },
  };
}

describe("createTapSource", () => {
  it("turns a plain tap into an observable user.tap envelope", () => {
    const { source, pushed } = harness(null);
    source.handleClick({ x: 12, y: 34 });

    expect(pushed).toEqual([
      {
        source: "os_event_watcher",
        event_name: "user.tap",
        ts: 1_000,
      },
    ]);
  });

  it.each([
    { points: null, pos: { x: 12, y: 34 }, region: null },
    { points: bothRegionsPoints(), pos: { x: 52, y: 61 }, region: "chest" },
  ])("logs tap with the pointer and the region it landed on ($region)", ({
    points,
    pos,
    region,
  }) => {
    const { source } = harness(points);
    source.handleClick(pos);

    expect(log.debug).toHaveBeenCalledWith("tap", { x: pos.x, y: pos.y, region });
  });

  it("maps a region hit to its configured motion", () => {
    const { source, pushed } = harness({
      head: null,
      chest: { x: 50, y: 60 },
      hips: { x: 50, y: 120 },
      charHpx: 200,
    });
    source.handleClick({ x: 52, y: 61 });

    expect(pushed).toEqual([
      {
        source: "os_event_watcher",
        event_name: "user.tap_region",
        ts: 1_000,
        payload: { motion_id: "shy" },
      },
    ]);
  });

  it("suppresses a region tap while its mapped motion is already playing", () => {
    const { source, pushed } = harness(
      {
        head: null,
        chest: { x: 50, y: 60 },
        hips: null,
        charHpx: 200,
      },
      undefined,
      { id: "shy", vrma_path: "/motions/shy.vrma" },
    );

    source.handleClick({ x: 50, y: 60 });

    expect(pushed).toEqual([]);
  });

  it("fires a region tap while a different motion is playing", () => {
    const { source, pushed } = harness(
      {
        head: null,
        chest: { x: 50, y: 60 },
        hips: null,
        charHpx: 200,
      },
      undefined,
      { id: "wave", vrma_path: "/motions/wave.vrma" },
    );

    source.handleClick({ x: 50, y: 60 });

    expect(pushed).toHaveLength(1);
    expect(pushed[0]?.event_name).toBe("user.tap_region");
  });

  it("fires a region tap when no motion is playing", () => {
    const { source, pushed } = harness({
      head: null,
      chest: { x: 50, y: 60 },
      hips: null,
      charHpx: 200,
    });

    source.handleClick({ x: 50, y: 60 });

    expect(pushed).toHaveLength(1);
    expect(pushed[0]?.event_name).toBe("user.tap_region");
  });

  it("fires a region tap when reading the current motion fails", () => {
    const { source, pushed } = harness(
      {
        head: null,
        chest: { x: 50, y: 60 },
        hips: null,
        charHpx: 200,
      },
      undefined,
      () => {
        throw new Error("renderer unavailable");
      },
    );

    expect(() => source.handleClick({ x: 50, y: 60 })).not.toThrow();
    expect(pushed).toHaveLength(1);
    expect(pushed[0]?.event_name).toBe("user.tap_region");
  });

  it("fires one bored candidate without a motion event, clears the streak, and makes the fifth click plain", () => {
    const { source, pushed, setTime } = harness(null);
    for (const time of [1_000, 1_500, 2_000, 2_500, 2_600]) {
      setTime(time);
      source.handleClick({ x: 1, y: 2 });
    }

    expect(pushed.filter((env) => env.event_name === "proactive.tap_bored")).toEqual([
      {
        source: "os_event_watcher",
        event_name: "proactive.tap_bored",
        ts: 2_500,
        payload: {
          cue_id: "tap_bored",
          label: "wants attention",
          context: "The user is poking repeatedly.",
        },
      },
    ]);
    expect(pushed.at(-1)?.event_name).toBe("user.tap");
  });

  it("expires a click exactly at the window boundary and never fires bored for spaced clicks", () => {
    const { source, pushed, setTime } = harness(null);
    for (const time of [0, 3_000, 6_000, 9_000, 12_000]) {
      setTime(time);
      source.handleClick({ x: 1, y: 2 });
    }
    expect(pushed.some((env) => env.event_name === "proactive.tap_bored")).toBe(false);
  });

  it("suppresses a repeated region reaction and bored, then resets when that tap completes the streak", () => {
    const drainSignals = vi.fn(() => [{ envelope: SIGNAL_ENVELOPE, items: [{ id: "buffered" }] }]);
    const { source, pushed, setTime } = harness(
      {
        head: null,
        chest: { x: 1, y: 2 },
        hips: null,
        charHpx: 200,
      },
      drainSignals,
      { id: "shy", vrma_path: "/motions/shy.vrma" },
    );
    for (const time of [1_000, 1_100, 1_200]) {
      setTime(time);
      source.handleClick({ x: 100, y: 100 });
    }
    setTime(1_300);
    source.handleClick({ x: 1, y: 2 });
    for (const time of [1_400, 1_500, 1_600, 1_700]) {
      setTime(time);
      source.handleClick({ x: 100, y: 100 });
    }

    expect(pushed.filter((env) => env.event_name === "user.tap_region")).toHaveLength(0);
    expect(pushed.filter((env) => env.event_name === "proactive.tap_bored")).toHaveLength(1);
    expect(pushed.at(-1)?.ts).toBe(1_700);
    expect(drainSignals).toHaveBeenCalledOnce();
  });

  it("adds drained signals only when non-empty and drains only on the firing click", () => {
    const drainSignals = vi.fn(() => [
      {
        envelope: SIGNAL_ENVELOPE,
        items: [{ kind: "calendar", title: "Meeting soon" }],
      },
    ]);
    const { source, pushed, setTime } = harness(null, drainSignals);

    for (const time of [1_000, 1_100, 1_200, 1_300]) {
      setTime(time);
      source.handleClick({ x: 1, y: 2 });
    }

    expect(drainSignals).toHaveBeenCalledOnce();
    expect(pushed.at(-1)?.payload).toEqual({
      cue_id: "tap_bored",
      label: "wants attention",
      context: "The user is poking repeatedly.",
      signals: [
        { envelope: SIGNAL_ENVELOPE, items: [{ kind: "calendar", title: "Meeting soon" }] },
      ],
    });
  });

  it("omits signals when the firing-click drain is empty", () => {
    const drainSignals = vi.fn(() => []);
    const { source, pushed, setTime } = harness(null, drainSignals);

    for (const time of [1_000, 1_100, 1_200, 1_300]) {
      setTime(time);
      source.handleClick({ x: 1, y: 2 });
    }

    expect(drainSignals).toHaveBeenCalledOnce();
    expect(pushed.at(-1)?.payload).not.toHaveProperty("signals");
  });

  it("fires one tier2 touch candidate alongside the tier1 region push", () => {
    const { source, pushed } = harness(bothRegionsPoints(), undefined, null, touchConfig());
    source.handleClick({ x: 50, y: 60 });

    expect(pushed).toEqual([
      {
        source: "os_event_watcher",
        event_name: "proactive.touch_chest",
        ts: 1_000,
        payload: {
          cue_id: "touch_chest",
          label: "chest poked",
          context: "The user just poked my chest.",
        },
      },
      {
        source: "os_event_watcher",
        event_name: "user.tap_region",
        ts: 1_000,
        payload: { motion_id: "shy" },
      },
    ]);
    expect(pushed[0]).not.toHaveProperty("dnd_override");
  });

  it("omits context from the touch candidate when the region cue has none", () => {
    const labelOnly: TapConfig = {
      ...config,
      region_cues: { chest: { label: "chest poked" }, hips: { label: "butt poked" } },
    };
    const { source, pushed } = harness(bothRegionsPoints(), undefined, null, labelOnly);
    source.handleClick({ x: 50, y: 60 });

    expect(pushed[0]?.payload).toEqual({ cue_id: "touch_chest", label: "chest poked" });
    expect(pushed[0]?.payload).not.toHaveProperty("context");
  });

  it("omits context from the bored candidate when bored_cue has none", () => {
    const labelOnly: TapConfig = { ...config, bored_cue: { label: "wants attention" } };
    const { source, pushed, setTime } = harness(null, undefined, null, labelOnly);
    for (const time of [1_000, 1_100, 1_200, 1_300]) {
      setTime(time);
      source.handleClick({ x: 1, y: 2 });
    }

    const payload = pushed.find((env) => env.event_name === "proactive.tap_bored")?.payload;
    expect(payload).toEqual({ cue_id: "tap_bored", label: "wants attention" });
    expect(payload).not.toHaveProperty("context");
  });

  it("suppresses the touch candidate within the cooldown and fires again after it elapses", () => {
    const { source, pushed, setTime } = harness(
      bothRegionsPoints(),
      undefined,
      null,
      touchConfig(),
    );
    const touches = () => pushed.filter((env) => env.event_name === "proactive.touch_chest");

    source.handleClick({ x: 50, y: 60 });
    setTime(2_000);
    source.handleClick({ x: 50, y: 60 });

    expect(touches()).toHaveLength(1);
    expect(pushed.filter((env) => env.event_name === "user.tap_region")).toHaveLength(2);

    setTime(61_000);
    source.handleClick({ x: 50, y: 60 });
    expect(touches()).toHaveLength(2);
    expect(touches().at(-1)?.ts).toBe(61_000);
  });

  it("shares one cooldown across regions", () => {
    const { source, pushed, setTime } = harness(
      bothRegionsPoints(),
      undefined,
      null,
      touchConfig(),
    );

    source.handleClick({ x: 50, y: 60 });
    setTime(2_000);
    source.handleClick({ x: 50, y: 120 });

    expect(pushed.filter((env) => env.event_name.startsWith("proactive.touch_"))).toEqual([
      expect.objectContaining({ event_name: "proactive.touch_chest" }),
    ]);
    expect(pushed.at(-1)?.payload).toEqual({ motion_id: "flustered" });
  });

  it("pushes no touch candidate when region_cues is absent", () => {
    const { source, pushed } = harness(bothRegionsPoints());
    source.handleClick({ x: 50, y: 60 });

    expect(pushed).toHaveLength(1);
    expect(pushed[0]?.event_name).toBe("user.tap_region");
  });

  it("still fires the touch candidate when the mapped motion is already playing", () => {
    const { source, pushed } = harness(
      bothRegionsPoints(),
      undefined,
      { id: "shy", vrma_path: "/motions/shy.vrma" },
      touchConfig(),
    );
    source.handleClick({ x: 50, y: 60 });

    expect(pushed).toHaveLength(1);
    expect(pushed[0]?.event_name).toBe("proactive.touch_chest");
  });

  it("adds emotion_id to the tier1 payload when region_emotions is configured", () => {
    const { source, pushed } = harness(bothRegionsPoints(), undefined, null, {
      ...config,
      region_emotions: { chest: "embarrassed" },
    });
    source.handleClick({ x: 50, y: 60 });

    expect(pushed).toHaveLength(1);
    expect(pushed[0]?.payload).toEqual({ motion_id: "shy", emotion_id: "embarrassed" });
  });

  it.each([
    {
      name: "a chest tap",
      act: (run: ReturnType<typeof harness>) => {
        run.source.handleClick({ x: 50, y: 60 });
      },
      expected: [
        {
          source: "os_event_watcher",
          event_name: "proactive.touch_chest",
          ts: 1_000,
          payload: {
            cue_id: "touch_chest",
            label: "chest poked",
            context: "The user just poked my chest.",
          },
        },
        { source: "os_event_watcher", event_name: "user.tap", ts: 1_000 },
      ],
    },
    {
      name: "a pat of 2 s",
      act: (run: ReturnType<typeof harness>) => {
        run.source.handlePatStart();
        run.setTime(3_000);
        run.source.handlePatEnd();
      },
      expected: [
        { source: "os_event_watcher", event_name: "user.tap", ts: 1_000 },
        { source: "os_event_watcher", event_name: "user.pat_end", ts: 3_000 },
        {
          source: "os_event_watcher",
          event_name: "proactive.head_pat",
          ts: 3_000,
          payload: { cue_id: "head_pat", label: "head patted", duration_s: 2 },
        },
      ],
    },
    {
      name: "four quick taps off any region",
      act: (run: ReturnType<typeof harness>) => {
        for (const time of [1_000, 1_200, 1_400, 1_600]) {
          run.setTime(time);
          run.source.handleClick({ x: 1, y: 2 });
        }
      },
      expected: [
        { source: "os_event_watcher", event_name: "user.tap", ts: 1_000 },
        { source: "os_event_watcher", event_name: "user.tap", ts: 1_200 },
        { source: "os_event_watcher", event_name: "user.tap", ts: 1_400 },
        {
          source: "os_event_watcher",
          event_name: "proactive.tap_bored",
          ts: 1_600,
          payload: {
            cue_id: "tap_bored",
            label: "wants attention",
            context: "The user is poking repeatedly.",
          },
        },
      ],
    },
  ])("a press that woke her shows only how she wakes: $name", ({ act, expected }) => {
    const wokeConfig: TapConfig = {
      ...config,
      region_emotions: { head: "relaxed", chest: "embarrassed", hips: "flustered" },
      region_marks: { head: "note", chest: "blush", hips: "blush" },
      region_cues: {
        head: { label: "head patted" },
        chest: { label: "chest poked", context: "The user just poked my chest." },
        hips: { label: "butt poked" },
      },
      spam_mark: "anger",
    };
    const run = harness(
      bothRegionsPoints(),
      undefined,
      null,
      wokeConfig,
      () => "neutral",
      () => true,
    );
    act(run);

    expect(run.pushed).toEqual(expected);
  });

  it("degrades malformed renderer results to a plain tap without throwing", () => {
    const { source, pushed } = harness({
      head: null,
      chest: { x: 0, y: 0 },
      hips: null,
      charHpx: Number.NaN,
    });
    expect(() => source.handleClick({ x: 0, y: 0 })).not.toThrow();
    expect(pushed[0]?.event_name).toBe("user.tap");
  });
});

describe("createTapSource — head pat", () => {
  it("reports whether a press point falls on the head region", () => {
    const { source } = harness(headPoints(), undefined, null, patConfig());

    expect(source.isHeadPoint({ x: 50, y: 22 })).toBe(true);
    expect(source.isHeadPoint({ x: 50, y: 60 })).toBe(false);
  });

  it("reports no head point when the renderer has no projection", () => {
    const { source } = harness(null, undefined, null, patConfig());

    expect(source.isHeadPoint({ x: 50, y: 22 })).toBe(false);
  });

  it("keeps a short tap on the head a plain tap, with no region reaction or touch cue", () => {
    const { source, pushed } = harness(headPoints(), undefined, null, {
      ...patConfig(),
      region_cues: { head: { label: "head patted" }, chest: { label: "chest poked" } },
      region_motions: { head: "head_pat", chest: "shy", hips: "flustered" },
    });
    source.handleClick({ x: 50, y: 22 });

    expect(pushed).toEqual([
      {
        source: "os_event_watcher",
        event_name: "user.tap",
        ts: 1_000,
      },
    ]);
  });

  it("leaves the head cue cooldown untouched when a head tap falls through to a plain tap", () => {
    const { source, pushed, setTime } = harness(headPoints(), undefined, null, patConfig());
    source.handleClick({ x: 50, y: 22 });

    setTime(2_000);
    source.handlePatStart();
    setTime(4_000);
    source.handlePatEnd();

    expect(pushed.filter((env) => env.event_name === "proactive.head_pat")).toHaveLength(1);
  });

  it("starts the pat with the configured head motion and emotion", () => {
    const { source, pushed } = harness(headPoints(), undefined, null, patConfig());
    source.handlePatStart();

    expect(pushed).toEqual([
      {
        source: "os_event_watcher",
        event_name: "user.pat_start",
        ts: 1_000,
        payload: { motion_id: "head_pat", emotion_id: "relaxed" },
      },
    ]);
  });

  it("ends the pat with a tier1 release and one tier2 cue carrying the rounded hold duration", () => {
    const { source, pushed, setTime } = harness(headPoints(), undefined, null, patConfig());
    source.handlePatStart();
    setTime(3_400);
    source.handlePatEnd();

    expect(pushed.slice(1)).toEqual([
      {
        source: "os_event_watcher",
        event_name: "user.pat_end",
        ts: 3_400,
      },
      {
        source: "os_event_watcher",
        event_name: "proactive.head_pat",
        ts: 3_400,
        payload: { cue_id: "head_pat", label: "head patted", duration_s: 2 },
      },
    ]);
  });

  it("reports a hold shorter than half a second as one second", () => {
    const { source, pushed, setTime } = harness(headPoints(), undefined, null, patConfig());
    source.handlePatStart();
    setTime(1_350);
    source.handlePatEnd();

    expect(pushed.at(-1)?.payload).toEqual({
      cue_id: "head_pat",
      label: "head patted",
      duration_s: 1,
    });
  });

  it("keeps the authored head cue context separate from the hold duration", () => {
    const { source, pushed, setTime } = harness(headPoints(), undefined, null, {
      ...patConfig(),
      region_cues: { head: { label: "head patted", context: "React in character." } },
    });
    source.handlePatStart();
    setTime(3_400);
    source.handlePatEnd();

    expect(pushed.at(-1)?.payload).toEqual({
      cue_id: "head_pat",
      label: "head patted",
      context: "React in character.",
      duration_s: 2,
    });
  });

  it("ends an aborted pat without pushing the release cue", () => {
    const { source, pushed, setTime } = harness(headPoints(), undefined, null, patConfig());
    source.handlePatStart();
    setTime(3_400);
    source.handlePatAbort();

    expect(pushed.map((env) => env.event_name)).toEqual(["user.pat_start", "user.pat_end"]);
  });

  it("leaves the cue cooldown unspent when a pat is aborted", () => {
    const { source, pushed, setTime } = harness(headPoints(), undefined, null, patConfig());
    source.handlePatStart();
    setTime(2_000);
    source.handlePatAbort();

    setTime(3_000);
    source.handlePatStart();
    setTime(5_000);
    source.handlePatEnd();

    expect(pushed.filter((env) => env.event_name === "proactive.head_pat")).toHaveLength(1);
  });

  it("pushes no pat cue when the head region has no configured cue", () => {
    const { source, pushed, setTime } = harness(headPoints(), undefined, null, config);
    source.handlePatStart();
    setTime(3_000);
    source.handlePatEnd();

    expect(pushed.map((env) => env.event_name)).toEqual(["user.pat_start", "user.pat_end"]);
  });

  it("shares the touch cue cooldown with region taps", () => {
    const { source, pushed, setTime } = harness(headPoints(), undefined, null, {
      ...patConfig(),
      region_cues: { head: { label: "head patted" }, chest: { label: "chest poked" } },
    });

    source.handleClick({ x: 50, y: 60 });
    setTime(2_000);
    source.handlePatStart();
    setTime(4_000);
    source.handlePatEnd();

    expect(pushed.filter((env) => env.event_name.startsWith("proactive."))).toEqual([
      expect.objectContaining({ event_name: "proactive.touch_chest" }),
    ]);

    setTime(70_000);
    source.handlePatStart();
    setTime(72_000);
    source.handlePatEnd();

    expect(pushed.filter((env) => env.event_name === "proactive.head_pat")).toHaveLength(1);
  });
});

describe("createTapSource — closeness", () => {
  it("plays the pat and tap clips of the current closeness and keeps the face", () => {
    let closeness: Closeness = "closer";
    const { source, pushed, setTime } = harness(
      headPoints(),
      undefined,
      null,
      closenessConfig(),
      () => closeness,
    );
    let ts = 1_000;
    for (const [c, pat, tap] of [
      ["closer", "head_pat_closer", "body_tap_closer"],
      ["neutral", "head_pat", "body_tap"],
      ["distant", "head_pat_distant", "body_tap_distant"],
    ] as const) {
      closeness = c;
      pushed.length = 0;
      setTime((ts += 10_000));
      source.handlePatStart();
      source.handleClick({ x: 50, y: 60 });
      source.handleClick({ x: 50, y: 120 });
      expect(pushed.map((env) => env.payload)).toEqual([
        { motion_id: pat, emotion_id: "relaxed" },
        { motion_id: tap, emotion_id: "embarrassed" },
        { motion_id: tap, emotion_id: "embarrassed" },
      ]);
    }
  });

  it("skips a tap while the clip of the current closeness is already playing", () => {
    const playing = { id: "body_tap_closer", vrma_path: "/motions/shy_02.vrma" };
    const { source, pushed } = harness(
      headPoints(),
      undefined,
      () => playing,
      closenessConfig(),
      () => "closer",
    );
    source.handleClick({ x: 50, y: 60 });
    expect(pushed).toEqual([]);

    playing.id = "body_tap";
    source.handleClick({ x: 50, y: 60 });
    expect(pushed.map((env) => env.payload)).toEqual([
      { motion_id: "body_tap_closer", emotion_id: "embarrassed" },
    ]);
  });

  it("picks touch mark and distant angry face by closeness and dedupes marks per touch_emotion_hold_ms", () => {
    const markConfig = {
      ...closenessConfig(),
      closeness_emotions: {
        head: { distant: "angry" },
        chest: { distant: "angry" },
        hips: { distant: "angry" },
      },
      region_marks: { head: "note", chest: "blush", hips: "blush" },
      closeness_marks: {
        head: { closer: "heart", distant: "anger" },
        chest: { distant: "anger" },
        hips: { distant: "anger" },
      },
      spam_mark: "anger",
    } as TapConfig;
    let closeness: Closeness = "neutral";
    const { source, pushed, setTime } = harness(
      headPoints(),
      undefined,
      null,
      markConfig,
      () => closeness,
    );

    const results: Array<{ event: string; payload: unknown }> = [];
    let ts = 1_000;
    for (const c of ["neutral", "closer", "distant"] as const) {
      closeness = c;
      for (const action of [
        () => source.handlePatStart(),
        () => source.handleClick({ x: 50, y: 60 }),
        () => source.handleClick({ x: 50, y: 120 }),
      ]) {
        ts += 5_000;
        setTime(ts);
        pushed.length = 0;
        action();
        for (const env of pushed) results.push({ event: env.event_name, payload: env.payload });
      }
    }

    expect(results).toEqual([
      {
        event: "user.pat_start",
        payload: { motion_id: "head_pat", emotion_id: "relaxed", mark: "note" },
      },
      {
        event: "user.tap_region",
        payload: { motion_id: "body_tap", emotion_id: "embarrassed", mark: "blush" },
      },
      {
        event: "user.tap_region",
        payload: { motion_id: "body_tap", emotion_id: "embarrassed", mark: "blush" },
      },
      {
        event: "user.pat_start",
        payload: { motion_id: "head_pat_closer", emotion_id: "relaxed", mark: "heart" },
      },
      {
        event: "user.tap_region",
        payload: { motion_id: "body_tap_closer", emotion_id: "embarrassed", mark: "blush" },
      },
      {
        event: "user.tap_region",
        payload: { motion_id: "body_tap_closer", emotion_id: "embarrassed", mark: "blush" },
      },
      {
        event: "user.pat_start",
        payload: { motion_id: "head_pat_distant", emotion_id: "angry", mark: "anger" },
      },
      {
        event: "user.tap_region",
        payload: { motion_id: "body_tap_distant", emotion_id: "angry", mark: "anger" },
      },
      {
        event: "user.tap_region",
        payload: { motion_id: "body_tap_distant", emotion_id: "angry", mark: "anger" },
      },
    ]);

    // Inside the 4 s touch_emotion_hold_ms window, a repeat touch omits mark.
    setTime(ts + 1_000);
    pushed.length = 0;
    source.handleClick({ x: 50, y: 60 });
    expect(pushed.map((env) => env.payload)).toEqual([
      { motion_id: "body_tap_distant", emotion_id: "angry" },
    ]);
  });

  it("emits anger mark on the fourth tap inside spam_window_ms, bypassing cooldown and preserving tap_bored rules", () => {
    const markConfig = {
      ...closenessConfig(),
      region_marks: { head: "note", chest: "blush", hips: "blush" },
      spam_mark: "anger",
    } as TapConfig;
    const plain = harness(null, undefined, null, markConfig);
    for (const time of [1_000, 1_200, 1_400, 1_600]) {
      plain.setTime(time);
      plain.source.handleClick({ x: 1, y: 2 });
    }
    expect(plain.pushed.slice(-2)).toEqual([
      {
        source: "os_event_watcher",
        event_name: "user.tap_spam",
        ts: 1_600,
        payload: { mark: "anger" },
      },
      {
        source: "os_event_watcher",
        event_name: "proactive.tap_bored",
        ts: 1_600,
        payload: {
          cue_id: "tap_bored",
          label: "wants attention",
          context: "The user is poking repeatedly.",
        },
      },
    ]);

    // Fourth tap on chest while motion is suppressed emits user.tap_spam without proactive.tap_bored.
    const suppressed = harness(
      bothRegionsPoints(),
      undefined,
      { id: "body_tap", vrma_path: "/motions/shy.vrma" },
      markConfig,
    );
    for (const time of [1_000, 1_100, 1_200]) {
      suppressed.setTime(time);
      suppressed.source.handleClick({ x: 1, y: 2 });
    }
    suppressed.setTime(1_300);
    suppressed.source.handleClick({ x: 50, y: 60 });
    expect(suppressed.pushed.filter((e) => e.event_name === "proactive.tap_bored")).toEqual([]);
    expect(suppressed.pushed.at(-1)).toEqual({
      source: "os_event_watcher",
      event_name: "user.tap_spam",
      ts: 1_300,
      payload: { mark: "anger" },
    });

    // Fourth tap on chest that plays attaches anger mark directly on user.tap_region and resets cooldown.
    const played = harness(bothRegionsPoints(), undefined, null, markConfig);
    played.setTime(1_000);
    played.source.handleClick({ x: 50, y: 60 });
    played.setTime(1_100);
    played.source.handleClick({ x: 1, y: 2 });
    played.setTime(1_200);
    played.source.handleClick({ x: 1, y: 2 });
    played.setTime(1_300);
    played.source.handleClick({ x: 50, y: 60 });
    expect(played.pushed.filter((e) => e.event_name === "proactive.tap_bored")).toEqual([]);
    expect(played.pushed.at(-1)).toEqual({
      source: "os_event_watcher",
      event_name: "user.tap_region",
      ts: 1_300,
      payload: { motion_id: "body_tap", emotion_id: "embarrassed", mark: "anger" },
    });
    // Cooldown restarted at 1_300, so a tap at 2_300 omits mark.
    played.setTime(2_300);
    played.pushed.length = 0;
    played.source.handleClick({ x: 50, y: 60 });
    expect(played.pushed.map((e) => e.payload)).toEqual([
      { motion_id: "body_tap", emotion_id: "embarrassed" },
    ]);
  });
});
