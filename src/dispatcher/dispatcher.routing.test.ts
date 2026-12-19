/**
 * dispatcher.routing.test.ts — classify → route (§5.1) and tap/pat emotion revert timing.
 *
 * Scope:
 *  - §5.1 classify: user.text_submitted (tier2) → backend_caller; user.drag_* / user.tap
 *    (tier1 half) → tier1/renderer.
 *  - Tap/pat emotion revert timing (touch_emotion_hold_ms).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeekConfig } from "../config/validators/avatar/types";
import type { ControlEnvelope } from "../contract";
import type { Logger } from "../logger";
import type { BackendCaller } from "./backend/backend-caller";
import { classify, isPaced } from "./core/classify";
import { type BusEnvelope, createEventBus, type EventBus } from "./core/event-bus";
import { createGuardrails, type Guardrails } from "./core/guardrails";
import { createDispatcher, type Dispatcher } from "./dispatcher";
import {
  createDefaultAddressedChain,
  type DeferredCall,
  env,
  makeDeferredBackendCaller,
  makeLogger,
  NOW,
  permissiveGuardrailsConfig,
} from "./test-helpers";
import { createTurnLog, type TurnLog } from "./turn/turn";

const PEEK_CONFIG: PeekConfig = {
  side_out_frac: 0.28,
  side_in_frac: 0.23,
  inset_frac: 0.12,
  mirror_side: "right",
};

let bus: EventBus;
let applyDirective: ReturnType<typeof vi.fn>;
let setPerchTarget: ReturnType<typeof vi.fn>;
let setPeekTarget: ReturnType<typeof vi.fn>;
let playMotion: ReturnType<typeof vi.fn>;
let getCurrentMotion: ReturnType<typeof vi.fn>;
let faces: Array<{ release: ReturnType<typeof vi.fn>; releaseAfterHold: ReturnType<typeof vi.fn> }>;
let renderer: {
  applyDirective: typeof applyDirective;
  setPerchTarget: typeof setPerchTarget;
  setPeekTarget: typeof setPeekTarget;
  playMotion: typeof playMotion;
  getCurrentMotion: typeof getCurrentMotion;
};
let peekEnter: ReturnType<typeof vi.fn<() => Promise<void>>>;
let peekExit: ReturnType<typeof vi.fn<() => Promise<void>>>;
let callDeferred: DeferredCall[];
let backendCaller: BackendCaller;
let guardrails: Guardrails;
let dispatcher: Dispatcher;
let logger: Logger;
let turnLog: TurnLog;
let speaking: boolean;

function setSpeaking(owed: boolean): void {
  speaking = owed;
  turnLog.setAudioOwed(owed);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  bus = createEventBus();
  faces = [];
  applyDirective = vi.fn((envelope: ControlEnvelope) => {
    if (!envelope.emotion) return null;
    const face = { release: vi.fn(), releaseAfterHold: vi.fn() };
    faces.push(face);
    return face;
  });
  setPerchTarget = vi.fn();
  setPeekTarget = vi.fn();
  playMotion = vi.fn(() => null);
  getCurrentMotion = vi.fn(() => null);
  peekEnter = vi.fn().mockResolvedValue(undefined);
  peekExit = vi.fn().mockResolvedValue(undefined);
  renderer = {
    applyDirective,
    setPerchTarget,
    setPeekTarget,
    playMotion,
    getCurrentMotion,
  };
  callDeferred = [];
  backendCaller = makeDeferredBackendCaller(callDeferred);
  guardrails = createGuardrails(permissiveGuardrailsConfig(), { now: () => Date.now() });
  logger = makeLogger();
  turnLog = createTurnLog();
  speaking = false;
  const deps = {
    bus,
    renderer: renderer as never,
    backendCaller,
    guardrails,
    turnLog,
    hasOutstandingSpeech: () => speaking,
    addressedChain: createDefaultAddressedChain(),
    peek: { enter: peekEnter, exit: peekExit },
    logger,
    peekConfig: () => PEEK_CONFIG,
  };
  dispatcher = createDispatcher(deps);
});
afterEach(() => {
  dispatcher.stop();
  vi.useRealTimers();
});

describe("dispatcher — routing (§5.1)", () => {
  it("classifies addressed.character as tier2 → backend_caller", () => {
    expect(
      classify(env({ source: "addressed_source", event_name: "addressed.character" })),
    ).toEqual({ tier: 2, target: "backend_caller" });
  });

  it("leaves the addressed source unpaced — a held pacer never delays an addressed turn", () => {
    expect(isPaced(env({ source: "addressed_source", event_name: "addressed.character" }))).toBe(
      false,
    );
  });

  it("routes user.text_submitted (tier2) to the backend caller", async () => {
    dispatcher.start();
    bus.push(env());
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(1);
  });

  it("routes user.drag_start (tier1) to renderer with drag motion + clears perch, NOT the backend", async () => {
    dispatcher.start();
    bus.push(env({ event_name: "user.drag_start" }));
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
    expect(applyDirective).toHaveBeenCalled();
    const arg = applyDirective.mock.calls[0][0];
    expect(arg.motion?.id).toBe("drag");
    // grabbing a perched character clears the stale perch at grab.
    expect(setPerchTarget).toHaveBeenCalledWith(null);
    // perch-clear must run BEFORE applyDirective so the drag motion is the last
    // playMotion and is not clobbered by setPerchTarget(null)'s playMotion(null).
    expect(setPerchTarget.mock.invocationCallOrder[0]).toBeLessThan(
      applyDirective.mock.invocationCallOrder[0],
    );
  });

  it("user.tap is observability-only and leaves the current motion untouched", async () => {
    dispatcher.start();
    bus.push(env({ event_name: "user.tap" }));
    await vi.advanceTimersByTimeAsync(20);
    expect(applyDirective).not.toHaveBeenCalled();
    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it("routes user.tap_region (tier1) to the payload motion", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.tap_region",
        payload: { motion_id: "embarrassed" },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(applyDirective).toHaveBeenCalledWith({
      speech_text: "",
      motion: { id: "embarrassed" },
    });
    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it("routes user.pat_start (tier1) to the payload motion + emotion", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.pat_start",
        payload: { motion_id: "head_pat", emotion_id: "relaxed" },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(applyDirective).toHaveBeenCalledWith({
      speech_text: "",
      motion: { id: "head_pat" },
      emotion: { id: "relaxed" },
    });
    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it("routes user.pat_end (tier1) back to idle", async () => {
    dispatcher.start();
    bus.push(env({ source: "os_event_watcher", event_name: "user.pat_end" }));
    await vi.advanceTimersByTimeAsync(20);
    expect(applyDirective).toHaveBeenCalledWith({ speech_text: "", motion: null });
    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it("does not classify removed user.tap_spam events", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.tap_spam",
        payload: { motion_id: "sulk" },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(applyDirective).not.toHaveBeenCalled();
    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    {},
    { motion_id: "" },
    { motion_id: 7 },
  ])("drops malformed tap motion payload %j with a warning", async (payload) => {
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.tap_region",
        payload,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(applyDirective).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  it("routes user.tap_region with emotion_id to the payload motion + emotion", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.tap_region",
        payload: { motion_id: "embarrassed", emotion_id: "embarrassed" },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(applyDirective).toHaveBeenCalledWith({
      speech_text: "",
      motion: { id: "embarrassed" },
      emotion: { id: "embarrassed" },
    });
    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it.each([
    "",
    7,
  ])("degrades malformed tap emotion_id %j to a motion-only directive", async (emotionId) => {
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.tap_region",
        payload: { motion_id: "embarrassed", emotion_id: emotionId },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(applyDirective).toHaveBeenCalledWith({
      speech_text: "",
      motion: { id: "embarrassed" },
    });
  });

  it("routes proactive.tap_bored (tier2) to the backend caller", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "proactive.tap_bored",
        dnd_override: false,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(1);
  });

  it("routes user.window_sit_enter (tier1) to renderer with window_sit motion, NOT the backend", async () => {
    dispatcher.start();
    bus.push(env({ event_name: "user.window_sit_enter" }));
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
    expect(applyDirective).toHaveBeenCalled();
    const arg = applyDirective.mock.calls[0][0];
    expect(arg.motion?.id).toBe("window_sit");
  });

  it("routes user.window_sit_exit (tier1) to renderer with motion null, NOT the backend", async () => {
    dispatcher.start();
    bus.push(env({ event_name: "user.window_sit_exit" }));
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
    expect(applyDirective).toHaveBeenCalled();
    const arg = applyDirective.mock.calls[0][0];
    expect(arg.motion).toBeNull();
  });

  it("configures a valid peek drop, then plays the mirrored peek clip without a directive", async () => {
    dispatcher.start();
    bus.push(
      env({
        event_name: "user.peek_drop",
        payload: { side: "right", target_local_xpx: 240 },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
    expect(setPerchTarget).toHaveBeenCalledWith(null);
    expect(setPeekTarget).toHaveBeenCalledWith({ targetXpx: 240 });
    expect(peekEnter).toHaveBeenCalledTimes(1);
    expect(playMotion).toHaveBeenCalledWith({ id: "peek", mirror: true });
    expect(applyDirective).not.toHaveBeenCalled();
    expect(setPerchTarget.mock.invocationCallOrder[0]).toBeLessThan(
      playMotion.mock.invocationCallOrder[0],
    );
    expect(setPeekTarget.mock.invocationCallOrder[0]).toBeLessThan(
      playMotion.mock.invocationCallOrder[0],
    );

    bus.push(env({ event_name: "user.peek_exit" }));
    await vi.advanceTimersByTimeAsync(20);
    expect(peekExit).toHaveBeenCalledTimes(1);
    expect(setPeekTarget).toHaveBeenLastCalledWith(null);
    expect(playMotion).toHaveBeenCalledTimes(1);
    expect(applyDirective).toHaveBeenLastCalledWith({ speech_text: "", motion: null });
  });

  it("mirrors only the configured peek side", async () => {
    dispatcher.start();
    bus.push(
      env({
        event_name: "user.peek_drop",
        payload: { side: "left", target_local_xpx: 80 },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);

    expect(playMotion).toHaveBeenCalledWith({ id: "peek", mirror: false });
    expect(setPeekTarget).toHaveBeenCalledWith({ targetXpx: 80 });
  });

  it("reads the configured mirror side when each peek drop is handled", async () => {
    let livePeekConfig = PEEK_CONFIG;
    dispatcher.stop();
    dispatcher = createDispatcher({
      bus,
      renderer: renderer as never,
      backendCaller,
      guardrails,
      turnLog,
      hasOutstandingSpeech: () => speaking,
      addressedChain: createDefaultAddressedChain(),
      logger,
      peekConfig: () => livePeekConfig,
    });
    dispatcher.start();
    livePeekConfig = { ...PEEK_CONFIG, mirror_side: "left" };

    bus.push(
      env({
        event_name: "user.peek_drop",
        payload: { side: "left", target_local_xpx: 80 },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);

    expect(playMotion).toHaveBeenCalledWith({ id: "peek", mirror: true });
  });

  it.each([
    undefined,
    {},
    { side: "left" },
    { side: "right", target_local_xpx: Number.NaN },
    { side: "right", target_local_xpx: Number.POSITIVE_INFINITY },
    { side: "top", target_local_xpx: 20 },
  ])("aborts malformed peek drop payload %j without any side effects", async (payload) => {
    dispatcher.start();
    bus.push(env({ event_name: "user.peek_drop", payload }));
    await vi.advanceTimersByTimeAsync(20);

    expect(logger.warn).toHaveBeenCalledWith(
      "peek_drop.malformed",
      expect.objectContaining({ payload }),
    );
    expect(setPerchTarget).not.toHaveBeenCalled();
    expect(playMotion).not.toHaveBeenCalled();
    expect(setPeekTarget).not.toHaveBeenCalled();
    expect(peekEnter).not.toHaveBeenCalled();
    expect(applyDirective).not.toHaveBeenCalled();
    expect(dispatcher.getPosture()).toEqual({ state: "standing" });
  });

  it.each([
    ["user.peek_exit", undefined],
    ["user.drag_start", undefined],
    ["user.window_sit_enter", undefined],
    ["user.window_sit_exit", undefined],
    ["user.window_sit_drop", { edge_local_ypx: 30 }],
  ] as const)("clears the peek target on %s", async (event_name, payload) => {
    dispatcher.start();
    bus.push(env({ event_name, payload }));
    await vi.advanceTimersByTimeAsync(20);

    expect(setPeekTarget).toHaveBeenCalledWith(null);
    expect(playMotion).not.toHaveBeenCalled();
  });

  it("clears the peek pin before setting the perch pin on peek-to-sit transition", async () => {
    dispatcher.start();
    bus.push(
      env({
        event_name: "user.window_sit_drop",
        payload: { edge_local_ypx: 30 },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);

    expect(setPeekTarget.mock.invocationCallOrder[0]).toBeLessThan(
      setPerchTarget.mock.invocationCallOrder[0],
    );
  });

  it("exits peek for drag and either sit entry path", async () => {
    dispatcher.start();
    for (const event_name of ["user.drag_start", "user.window_sit_enter", "user.window_sit_drop"]) {
      bus.push(
        env({
          event_name,
          payload: event_name === "user.window_sit_drop" ? { edge_local_ypx: 30 } : undefined,
        }),
      );
      await vi.advanceTimersByTimeAsync(20);
    }
    expect(peekExit).toHaveBeenCalledTimes(3);
  });

  it("keeps peek events renderable when the optional side-channel is absent", async () => {
    dispatcher.stop();
    dispatcher = createDispatcher({
      bus,
      renderer: renderer as never,
      peekConfig: () => PEEK_CONFIG,
      backendCaller,
      guardrails,
      turnLog,
      hasOutstandingSpeech: () => speaking,
      addressedChain: createDefaultAddressedChain(),
      logger,
    });
    dispatcher.start();
    bus.push(
      env({
        event_name: "user.peek_drop",
        payload: { side: "left", target_local_xpx: 80 },
      }),
    );
    bus.push(env({ event_name: "user.peek_exit", ts: NOW + 1 }));
    await vi.advanceTimersByTimeAsync(40);
    expect(playMotion).toHaveBeenCalledWith({ id: "peek", mirror: false });
    expect(applyDirective).toHaveBeenCalledTimes(1);
  });

  it("routes proactive.cowork (tier2) to the backend caller", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "timer_scheduler",
        event_name: "proactive.cowork",
        ts: NOW,
        dnd_override: false,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(
      "fire",
      expect.objectContaining({ event_name: "proactive.cowork", tier: 2 }),
    );
  });

  it("routes schedule.morning (tier2) to backend_caller", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "timer_scheduler",
        event_name: "schedule.morning",
        ts: NOW,
        dnd_override: false,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(1);
  });

  it("routes proactive.<id> (tier2) to backend_caller", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "timer_scheduler",
        event_name: "proactive.mid_check",
        ts: NOW,
        dnd_override: false,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(1);
  });

  it("routes signals.catchup (tier2) to backend_caller", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "timer_scheduler",
        event_name: "signals.catchup",
        ts: NOW,
        dnd_override: false,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(1);
  });

  it("routes signals.batch as tier2 to backend_caller", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "timer_scheduler",
        event_name: "signals.batch",
        ts: NOW,
        dnd_override: false,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(
      "fire",
      expect.objectContaining({ event_name: "signals.batch", tier: 2 }),
    );
  });

  it("routes user.window_sit_drop (tier1) to renderer with window_sit motion + setPerchTarget, NOT the backend", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.window_sit_drop",
        payload: { edge_local_ypx: 30 },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
    expect(applyDirective).toHaveBeenCalled();
    const arg = applyDirective.mock.calls[0][0];
    expect(arg.motion?.id).toBe("window_sit");
    expect(setPerchTarget).toHaveBeenCalledWith({ edgeLocalYpx: 30 });
  });

  it.each([
    { event_name: "user.window_sit_drop", perch: { edgeLocalYpx: 30 } },
    { event_name: "avatar.window_sit", perch: { edgeLocalYpx: 30 } },
    { event_name: "user.window_sit_enter", perch: null },
  ])("$event_name with window_sit already playing requests no second window_sit", async ({
    event_name,
    perch,
  }) => {
    getCurrentMotion.mockReturnValue({ id: "window_sit", vrma_path: "/motions/window_sit.vrma" });
    dispatcher.start();
    bus.push(env({ source: "os_event_watcher", event_name, payload: { edge_local_ypx: 30 } }));
    await vi.advanceTimersByTimeAsync(20);
    expect(applyDirective).not.toHaveBeenCalled();
    if (perch) expect(setPerchTarget).toHaveBeenCalledWith(perch);
    else expect(setPerchTarget).not.toHaveBeenCalled();
  });

  it("clears the perch on user.window_sit_exit via setPerchTarget(null)", async () => {
    dispatcher.start();
    bus.push(env({ event_name: "user.window_sit_exit" }));
    await vi.advanceTimersByTimeAsync(20);
    expect(setPerchTarget).toHaveBeenCalledWith(null);
  });

  it("does NOT set a perch target on user.window_sit_enter (sit in place)", async () => {
    dispatcher.start();
    bus.push(env({ event_name: "user.window_sit_enter" }));
    await vi.advanceTimersByTimeAsync(20);
    expect(setPerchTarget).not.toHaveBeenCalled();
  });

  it("aborts a malformed window sit drop without setting posture", async () => {
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.window_sit_drop",
        payload: {}, // no edge_local_ypx
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(logger.warn).toHaveBeenCalledWith(
      "perch_target.malformed",
      expect.objectContaining({ payload: {} }),
    );
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(setPerchTarget).not.toHaveBeenCalled();
    expect(applyDirective).not.toHaveBeenCalled();
    expect(dispatcher.getPosture()).toEqual({ state: "standing" });
  });
});

describe("dispatcher — tap and pat faces take a lease", () => {
  function pushEmotionTap(ts = NOW): void {
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.tap_region",
        ts,
        payload: { motion_id: "embarrassed", emotion_id: "embarrassed" },
      }),
    );
  }

  function pushPatStart(
    ts = NOW,
    payload: Record<string, unknown> = { motion_id: "head_pat", emotion_id: "relaxed" },
  ): void {
    bus.push(env({ source: "os_event_watcher", event_name: "user.pat_start", ts, payload }));
  }

  function pushPatEnd(ts = NOW): void {
    bus.push(env({ source: "os_event_watcher", event_name: "user.pat_end", ts }));
  }

  it("gives a tap's face back after its hold", async () => {
    dispatcher.start();
    pushEmotionTap();
    await vi.advanceTimersByTimeAsync(20);

    expect(faces).toHaveLength(1);
    expect(faces[0]!.releaseAfterHold).toHaveBeenCalledTimes(1);
    expect(faces[0]!.release).not.toHaveBeenCalled();

    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.tap_region",
        payload: { motion_id: "embarrassed" },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(faces).toHaveLength(1);
  });

  it("gives a tap's face back while speech is owed", async () => {
    dispatcher.start();
    setSpeaking(true);
    pushEmotionTap();
    await vi.advanceTimersByTimeAsync(20);

    expect(faces[0]!.releaseAfterHold).toHaveBeenCalledTimes(1);
  });

  it("holds a pat's face until the release, then gives it back after its hold", async () => {
    dispatcher.start();
    pushPatStart();
    await vi.advanceTimersByTimeAsync(20);
    expect(faces).toHaveLength(1);
    expect(faces[0]!.releaseAfterHold).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(8_000);
    expect(faces[0]!.releaseAfterHold).not.toHaveBeenCalled();

    pushPatEnd(NOW + 1);
    await vi.advanceTimersByTimeAsync(20);
    expect(faces[0]!.releaseAfterHold).toHaveBeenCalledTimes(1);
  });

  it("gives a previous pat's face back when a new pat starts", async () => {
    dispatcher.start();
    pushPatStart();
    await vi.advanceTimersByTimeAsync(20);
    pushPatStart(NOW + 20);
    await vi.advanceTimersByTimeAsync(20);

    expect(faces).toHaveLength(2);
    expect(faces[0]!.release).toHaveBeenCalledTimes(1);
    expect(faces[1]!.releaseAfterHold).not.toHaveBeenCalled();
  });

  it.each<[string, () => void]>([
    ["a pat whose start applied no emotion", () => pushPatStart(NOW, { motion_id: "head_pat" })],
    ["a release with no pat before it", () => {}],
  ])("%s gives nothing back", async (_label, before) => {
    dispatcher.start();
    before();
    pushPatEnd(NOW + 20);
    await vi.advanceTimersByTimeAsync(8_000);

    expect(faces).toEqual([]);
  });

  it("gives a held pat face back when the dispatcher stops", async () => {
    dispatcher.start();
    pushPatStart();
    await vi.advanceTimersByTimeAsync(20);

    dispatcher.stop();

    expect(faces[0]!.release).toHaveBeenCalledTimes(1);
  });
});

describe("dispatcher — realized gesture reactions", () => {
  const TOUCH_PAYLOAD = { cue_id: "touch_chest", label: "chest poked" };

  function callTrigger(index: number): BusEnvelope {
    return (backendCaller.call as ReturnType<typeof vi.fn>).mock.calls[index][0]
      .trigger as BusEnvelope;
  }

  function scriptMotion(dropsMotion: boolean): void {
    let current: { id: string; vrma_path: string; kind: "oneshot" } | null = null;
    renderer.applyDirective.mockImplementation((envelope: ControlEnvelope) => {
      if (!dropsMotion && envelope.motion) {
        current = {
          id: envelope.motion.id,
          vrma_path: `/motions/${envelope.motion.id}.vrma`,
          kind: "oneshot",
        };
      }
      if (!envelope.emotion) return null;
      const face = { release: vi.fn(), releaseAfterHold: vi.fn() };
      faces.push(face);
      return face;
    });
    renderer.getCurrentMotion.mockImplementation(() => current);
  }

  it("stamps the realized face and motion on the matching touch cue, never on a later lone cue", async () => {
    scriptMotion(false);
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.tap_region",
        ts: NOW,
        payload: { motion_id: "shy", emotion_id: "embarrassed" },
      }),
    );
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "proactive.touch_chest",
        ts: NOW,
        payload: TOUCH_PAYLOAD,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);

    expect(callDeferred).toHaveLength(1);
    expect(callTrigger(0).payload?.reacted).toEqual({ face: "embarrassed", motion: "shy" });
    callDeferred[0]!.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);

    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "proactive.touch_chest",
        ts: NOW + 1_000,
        payload: TOUCH_PAYLOAD,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);

    expect(callDeferred).toHaveLength(2);
    expect(callTrigger(1).payload?.reacted).toBeUndefined();
  });

  it("omits the motion when a held posture drops it", async () => {
    scriptMotion(true);
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.tap_region",
        ts: NOW,
        payload: { motion_id: "shy", emotion_id: "relaxed" },
      }),
    );
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "proactive.touch_chest",
        ts: NOW,
        payload: TOUCH_PAYLOAD,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);

    expect(callDeferred).toHaveLength(1);
    expect(callTrigger(0).payload?.reacted).toEqual({ face: "relaxed" });
  });

  it("stamps a pat's realized face and motion on its head pat cue", async () => {
    scriptMotion(false);
    dispatcher.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "user.pat_start",
        ts: NOW,
        payload: { motion_id: "head_pat", emotion_id: "relaxed" },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    bus.push(env({ source: "os_event_watcher", event_name: "user.pat_end", ts: NOW + 1_000 }));
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "proactive.head_pat",
        ts: NOW + 1_000,
        payload: { cue_id: "head_pat", label: "head patted", duration_s: 1 },
      }),
    );
    await vi.advanceTimersByTimeAsync(20);

    expect(callDeferred).toHaveLength(1);
    expect(callTrigger(0).payload?.reacted).toEqual({ face: "relaxed", motion: "head_pat" });
  });
});
