/**
 * dispatcher.guardrails.test.ts — §6 guardrail gating and the global proactive pacer gate.
 *
 * Scope:
 *  - §6 guardrail gating: debounce/rate-limit drops reaching backend_caller.
 *  - The global proactive pacer gate: a hold silences proactive/loop-cue fires but never a
 *    gesture cue or a user turn, and never spends a guardrail slot on a held fire.
 */

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { PeekConfig } from "../config/validators/avatar/types";
import type { Logger } from "../logger";
import type { BackendCaller } from "./backend/backend-caller";
import type { CandidateRecorder } from "./backend/candidate-recorder";
import { type BusEnvelope, createEventBus, type EventBus } from "./core/event-bus";
import { createGuardrails, type Guardrails } from "./core/guardrails";
import { createDispatcher, type Dispatcher, type DispatcherDeps } from "./dispatcher";
import {
  createDefaultAddressedChain,
  type DeferredCall,
  env,
  makeDeferredBackendCaller,
  makeLogger,
  NOW,
  permissiveGuardrailsConfig,
  realGuardrailsConfig,
  userEnv,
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
let renderer: {
  applyDirective: typeof applyDirective;
  setPerchTarget: typeof setPerchTarget;
  setPeekTarget: typeof setPeekTarget;
  playMotion: typeof playMotion;
};
let peekEnter: ReturnType<typeof vi.fn<() => Promise<void>>>;
let peekExit: ReturnType<typeof vi.fn<() => Promise<void>>>;
let callDeferred: DeferredCall[];
let backendCaller: BackendCaller;
let guardrails: Guardrails;
let dispatcher: Dispatcher;
let logger: Logger;
let turnLog: TurnLog;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  bus = createEventBus();
  applyDirective = vi.fn();
  setPerchTarget = vi.fn();
  setPeekTarget = vi.fn();
  playMotion = vi.fn(() => null);
  peekEnter = vi.fn().mockResolvedValue(undefined);
  peekExit = vi.fn().mockResolvedValue(undefined);
  renderer = {
    applyDirective,
    setPerchTarget,
    setPeekTarget,
    playMotion,
  };
  callDeferred = [];
  backendCaller = makeDeferredBackendCaller(callDeferred);
  guardrails = createGuardrails(permissiveGuardrailsConfig(), { now: () => Date.now() });
  logger = makeLogger();
  turnLog = createTurnLog();
  const deps = {
    bus,
    renderer: renderer as never,
    backendCaller,
    guardrails,
    turnLog,
    hasOutstandingSpeech: () => false,
    peek: { enter: peekEnter, exit: peekExit },
    logger,
    peekConfig: () => PEEK_CONFIG,
    addressedChain: createDefaultAddressedChain(),
  };
  dispatcher = createDispatcher(deps);
});
afterEach(() => {
  dispatcher.stop();
  vi.useRealTimers();
});

describe("dispatcher — addressed chain cap", () => {
  function addressedEnv(seqId: number): BusEnvelope {
    return {
      seq_id: seqId,
      source: "addressed_source",
      event_name: "addressed.character",
      ts: NOW + seqId,
      payload: { from: "perlica", name: "Perlica", line: "natsume, you took my chair" },
    };
  }

  /** Push one addressed envelope and let its turn begin and settle. */
  async function runAddressed(seqId: number): Promise<void> {
    bus.push(addressedEnv(seqId));
    await vi.advanceTimersByTimeAsync(20);
    callDeferred.at(-1)?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
  }

  it("drops the third addressed turn in a row as addressed_cap, logged at info", async () => {
    dispatcher.start();
    await runAddressed(1);
    await runAddressed(2);
    await runAddressed(3);

    expect(dispatcher.recentDrops()).toContainEqual(
      expect.objectContaining({ event_name: "addressed.character", reason: "addressed_cap" }),
    );
    expect(logger.info).toHaveBeenCalledWith("drop", {
      event_name: "addressed.character",
      reason: "addressed_cap",
      seq_id: 3,
    });
  });

  it("releases only the addressed entries the chain has room for, and drops the excess as addressed_cap", async () => {
    dispatcher.start();
    await runAddressed(1);
    // A gesture reaction holds the slot while two addressed lines arrive behind it.
    bus.push({
      seq_id: 9,
      source: "os_event_watcher",
      event_name: "proactive.touch_chest",
      ts: NOW + 9,
      payload: { cue_id: "touch_chest", label: "chest poked" },
    });
    await vi.advanceTimersByTimeAsync(20);
    bus.push(addressedEnv(2));
    bus.push(addressedEnv(3));
    await vi.advanceTimersByTimeAsync(20);
    callDeferred.at(-1)?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);

    const trigger = vi.mocked(backendCaller.call).mock.calls.at(-1)![0].trigger;
    expect(trigger.ts).toBe(NOW + 2);
    expect(trigger.payload?.waited).toBeUndefined();
    expect(dispatcher.recentDrops()).toEqual([
      expect.objectContaining({ ts: NOW + 3, reason: "addressed_cap" }),
    ]);
  });

  it("a user turn in between resets the chain", async () => {
    dispatcher.start();
    await runAddressed(1);
    await runAddressed(2);
    bus.push(userEnv("hello"));
    await vi.advanceTimersByTimeAsync(20);
    callDeferred.at(-1)?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
    await runAddressed(3);

    expect(dispatcher.recentDrops()).not.toContainEqual(
      expect.objectContaining({ reason: "addressed_cap" }),
    );
  });

  it("a cap-dropped envelope spends no tier2 slot — the next cue still passes", async () => {
    dispatcher.start();
    await runAddressed(1);
    await runAddressed(2);
    const arrive = vi.spyOn(guardrails, "arrive");
    await runAddressed(3);
    expect(arrive).not.toHaveBeenCalled();

    bus.push({
      seq_id: 9,
      source: "os_event_watcher",
      event_name: "proactive.touch_chest",
      ts: NOW + 9,
      payload: { cue_id: "touch_chest", label: "chest poked" },
    });
    await vi.advanceTimersByTimeAsync(20);
    expect(arrive).toHaveBeenCalledTimes(1);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(3);
  });

  it("an addressed envelope that rides a user turn does not count", async () => {
    dispatcher.start();
    bus.push({
      seq_id: 1,
      source: "os_event_watcher",
      event_name: "proactive.touch_chest",
      ts: NOW + 1,
      payload: { cue_id: "touch_chest", label: "chest poked" },
    });
    await vi.advanceTimersByTimeAsync(20);
    // In flight — the addressed envelope waits, un-begun, and rides the user turn.
    bus.push(addressedEnv(2));
    await vi.advanceTimersByTimeAsync(20);
    bus.push(userEnv("hello"));
    await vi.advanceTimersByTimeAsync(20);
    callDeferred.at(-1)?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
    const userTrigger = vi.mocked(backendCaller.call).mock.calls.at(-1)![0].trigger;
    expect((userTrigger.payload?.waited as BusEnvelope[]).map((e) => e.event_name)).toEqual([
      "addressed.character",
    ]);

    await runAddressed(3);
    await runAddressed(4);
    expect(dispatcher.recentDrops()).not.toContainEqual(
      expect.objectContaining({ reason: "addressed_cap" }),
    );
  });

  it("onTurnClosed fires once per turn at the over edge, and with the displaced turn's values when the next begins", async () => {
    const onTurnClosed = vi.fn();
    const d = createDispatcher({
      bus,
      renderer: renderer as never,
      backendCaller,
      guardrails,
      turnLog,
      hasOutstandingSpeech: () => false,
      logger,
      peekConfig: () => PEEK_CONFIG,
      addressedChain: createDefaultAddressedChain(),
      onTurnClosed,
    });
    d.start();
    bus.push(addressedEnv(1));
    await vi.advanceTimersByTimeAsync(20);
    const id = turnLog.current()!.id;
    turnLog.setSpokeText(id, true);
    callDeferred.at(-1)?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
    expect(onTurnClosed).toHaveBeenCalledTimes(1);
    expect(onTurnClosed).toHaveBeenCalledWith({ id, outcome: "ok", spokeText: true });

    // Displacement: the user speaks while the turn is still open — the next begin closes it.
    onTurnClosed.mockClear();
    bus.push(addressedEnv(2));
    await vi.advanceTimersByTimeAsync(20);
    const id2 = turnLog.current()!.id;
    turnLog.setSpokeText(id2, true);
    bus.push(userEnv("hello"));
    await vi.advanceTimersByTimeAsync(20);
    expect(onTurnClosed).toHaveBeenCalledTimes(1);
    expect(onTurnClosed).toHaveBeenCalledWith({
      id: id2,
      outcome: "superseded_by_user",
      spokeText: true,
    });
    d.stop();
  });

  it("a throwing onTurnClosed is warned once per turn and leaves the next turn runnable", async () => {
    const onTurnClosed = vi.fn(() => {
      throw new Error("hook down");
    });
    const d = createDispatcher({
      bus,
      renderer: renderer as never,
      backendCaller,
      guardrails,
      turnLog,
      hasOutstandingSpeech: () => false,
      logger,
      peekConfig: () => PEEK_CONFIG,
      addressedChain: createDefaultAddressedChain(),
      onTurnClosed,
    });
    d.start();
    await runAddressed(1);
    expect(onTurnClosed).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith("turn_hook_failed", {
      error: "Error: hook down",
    });

    await runAddressed(2);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(2);
    expect(onTurnClosed).toHaveBeenCalledTimes(2);
    d.stop();
  });
});

describe("dispatcher — routed user turns", () => {
  function routedEnv(payload: Record<string, unknown>): BusEnvelope {
    return { ...userEnv("hi"), payload: { text: "hi", ...payload } };
  }

  function make(hooks: {
    onTurnClosed?: DispatcherDeps["onTurnClosed"];
    onTurnDropped?: DispatcherDeps["onTurnDropped"];
  }): Dispatcher {
    const d = createDispatcher({
      bus,
      renderer: renderer as never,
      backendCaller,
      guardrails,
      turnLog,
      hasOutstandingSpeech: () => false,
      logger,
      peekConfig: () => PEEK_CONFIG,
      addressedChain: createDefaultAddressedChain(),
      ...hooks,
    });
    d.start();
    return d;
  }

  it("reports the send id of a routed user turn when it closes", async () => {
    const onTurnClosed = vi.fn();
    const d = make({ onTurnClosed });
    bus.push(routedEnv({ send_id: "s1" }));
    await vi.advanceTimersByTimeAsync(20);
    callDeferred.at(-1)?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);

    expect(onTurnClosed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sendId: "s1" }));
    d.stop();
  });

  it.each([
    ["user.text_submitted", { text: "  user\nquestion  " }, { userText: "  user\nquestion  " }],
    ["proactive.idle", {}, {}],
  ])("closes %s with its admitted user text", async (eventName, payload, extra) => {
    const onTurnClosed = vi.fn();
    const d = make({ onTurnClosed });
    bus.push({ ...userEnv(""), event_name: eventName, payload });
    await vi.advanceTimersByTimeAsync(20);
    const id = turnLog.current()!.id;
    callDeferred.at(-1)?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
    expect(onTurnClosed).toHaveBeenCalledExactlyOnceWith({
      id,
      outcome: "ok",
      spokeText: false,
      ...extra,
    });
    d.stop();
  });

  it("reports no send id for a user turn typed in the window", async () => {
    const onTurnClosed = vi.fn();
    const d = make({ onTurnClosed });
    bus.push(routedEnv({}));
    await vi.advanceTimersByTimeAsync(20);
    callDeferred.at(-1)?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);

    expect(onTurnClosed.mock.calls[0]?.[0]).not.toHaveProperty("sendId");
    d.stop();
  });

  it("hands the envelope of a turn that failed before speaking to onTurnDropped", async () => {
    const onTurnDropped = vi.fn();
    const d = make({ onTurnDropped });
    bus.push(routedEnv({ send_id: "s1" }));
    await vi.advanceTimersByTimeAsync(20);
    callDeferred.at(-1)?.resolve("not_configured");
    await vi.advanceTimersByTimeAsync(20);

    expect(onTurnDropped).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { text: "hi", send_id: "s1" } }),
      "not_configured",
    );
    d.stop();
  });
});

describe("dispatcher — guardrail gating (§6)", () => {
  /** Create dispatcher with real-config (§6 values) guardrails. */
  function makeGated(over: Partial<DispatcherDeps> = {}): { d: Dispatcher; g: Guardrails } {
    const g = createGuardrails(realGuardrailsConfig(), { now: () => Date.now() });
    const d = createDispatcher({
      bus,
      renderer: renderer as never,
      peekConfig: () => PEEK_CONFIG,
      backendCaller,
      guardrails: g,
      turnLog,
      hasOutstandingSpeech: () => false,
      addressedChain: createDefaultAddressedChain(),
      logger,
      ...over,
    });
    return { d, g };
  }

  const letterThrow = (ts: number, text = "Come sit with me by the window"): BusEnvelope => ({
    source: "letters_source",
    event_name: "proactive.letter_thrown_away",
    ts,
    payload: { text, written_at: ts - 2 * 86_400_000, read_at: null, past: false },
  });

  it("lets two throws within one second both reach the backend, the second as a waited line during a Focus", async () => {
    const { d } = makeGated({ isDndOn: () => true });
    d.start();
    const first = letterThrow(NOW);
    const second = letterThrow(NOW + 1, "I kept your seat warm");
    bus.push(first);
    bus.push(second);
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    const trigger = vi.mocked(backendCaller.call).mock.calls[0]![0].trigger;
    expect(trigger.event_name).toBe("proactive.letter_thrown_away");
    expect(trigger.payload?.waited).toEqual([second]);
    expect(d.recentDrops()).toEqual([]);
    d.stop();
  });

  it("keeps a throw one second after a touch despite the os_event_watcher debounce", async () => {
    const { d } = makeGated();
    d.start();
    bus.push(env({ source: "os_event_watcher", event_name: "proactive.touch_chest", ts: NOW }));
    await vi.advanceTimersByTimeAsync(20);
    callDeferred[0]?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
    vi.mocked(backendCaller.call).mockClear();

    await vi.advanceTimersByTimeAsync(1000);
    bus.push(letterThrow(Date.now()));
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(vi.mocked(backendCaller.call).mock.calls[0]![0].trigger.event_name).toBe(
      "proactive.letter_thrown_away",
    );
    expect(d.recentDrops().some((drop) => drop.reason === "guardrail_drop")).toBe(false);
    d.stop();
  });

  it("debounce drops a 2nd same-source tier2 within the window", async () => {
    const { d } = makeGated();
    d.start();
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "proactive.drag_held",
        ts: NOW,
        dnd_override: false,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    callDeferred[0]?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
    (backendCaller.call as ReturnType<typeof vi.fn>).mockClear();
    // 2nd os_event_watcher fire within 5s — debounce drop, no new backend call.
    bus.push(
      env({
        source: "os_event_watcher",
        event_name: "proactive.drag_held",
        ts: NOW + 1,
        dnd_override: false,
      }),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
    expect(d.recentDrops(10).some((dr) => dr.reason === "guardrail_drop")).toBe(true);
    d.stop();
  });
});

describe("dispatcher — global proactive pacer gate", () => {
  /** Pacer stub: a turn start anchors the hold, exactly as the real pacer does. */
  function fakePacer(holding: boolean) {
    let current = holding;
    return {
      isHolding: () => current,
      noteTurnStart: vi.fn(() => {
        current = true;
      }),
      open(): void {
        current = false;
      },
    };
  }

  function proactiveEnv(over: Partial<BusEnvelope> = {}): BusEnvelope {
    return {
      source: "screen_watcher",
      event_name: "proactive.screen_app_switched",
      ts: NOW,
      dnd_override: false,
      ...over,
    };
  }

  /** A loop cue / schedule / signals / agent fire — everything the timer scheduler pushes. */
  const loopCueEnv = (over: Partial<BusEnvelope> = {}): BusEnvelope =>
    proactiveEnv({ source: "timer_scheduler", event_name: "proactive.cowork", ...over });

  /** A gesture cue — a physical interaction the user just made, never paced. */
  const gestureEnv = (over: Partial<BusEnvelope> = {}): BusEnvelope =>
    proactiveEnv({ source: "os_event_watcher", event_name: "proactive.touch_head", ...over });

  function fakeCandidates(): CandidateRecorder {
    return { held: vi.fn(), end: vi.fn() };
  }

  function build(
    pacer: ReturnType<typeof fakePacer>,
    candidates: CandidateRecorder,
    over: {
      guardrails?: Guardrails;
      onTurnDropped?: (env: BusEnvelope, reason: string) => void;
    } = {},
  ) {
    return createDispatcher({
      bus,
      renderer: renderer as never,
      backendCaller,
      guardrails: over.guardrails ?? guardrails,
      onTurnDropped: over.onTurnDropped,
      turnLog,
      hasOutstandingSpeech: () => false,
      addressedChain: createDefaultAddressedChain(),
      logger,
      peekConfig: () => PEEK_CONFIG,
      pacer,
      candidates,
    });
  }

  it("keeps a proactive candidate waiting while the pacer holds, notes the gap, and sends it once the window opens", async () => {
    const pacer = fakePacer(true);
    const candidates = fakeCandidates();
    const onTurnDropped = vi.fn();
    const d = build(pacer, candidates, { onTurnDropped });
    d.start();

    const trigger = proactiveEnv();
    bus.push(trigger);
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).not.toHaveBeenCalled();
    expect(d.inFlight()).toBeNull();
    expect(d.recentDrops()).toEqual([]);
    expect(onTurnDropped).not.toHaveBeenCalled();
    expect(candidates.held).toHaveBeenCalledWith(expect.any(String), ["gap"]);
    expect(candidates.end).not.toHaveBeenCalled();

    pacer.open();
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(vi.mocked(backendCaller.call).mock.calls[0]![0].trigger).toMatchObject(trigger);
    d.stop();
  });

  it("keeps a loop cue from the timer scheduler waiting while the pacer holds", async () => {
    const pacer = fakePacer(true);
    const d = build(pacer, fakeCandidates());
    d.start();

    bus.push(loopCueEnv());
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).not.toHaveBeenCalled();
    expect(d.recentDrops()).toEqual([]);
    // A candidate that never went out is not a fire.
    expect(logger.info).not.toHaveBeenCalledWith("fire", expect.anything());
    expect(d.queue()).toEqual([expect.objectContaining({ event_name: "proactive.cowork" })]);
    d.stop();
  });

  // A gesture cue is the user's own physical interaction — the gap is about YUI speaking up
  // on her own, so it never applies to one.
  it("lets a gesture cue through while the pacer holds, and re-anchors on it", async () => {
    const pacer = fakePacer(true);
    const candidates = fakeCandidates();
    const d = build(pacer, candidates);
    d.start();

    bus.push(gestureEnv());
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(pacer.noteTurnStart).toHaveBeenCalledOnce();
    expect(candidates.end).not.toHaveBeenCalled();
    expect(d.recentDrops()).toEqual([]);
    d.stop();
  });

  // A slot is spent only once a turn is admitted, so held fires never use the cap.
  it("spends no guardrail slot on a held fire, so a later turn still passes the cap", async () => {
    const cfg = permissiveGuardrailsConfig();
    cfg.rate_limit.tier2_max = 3;
    const capped = createGuardrails(cfg, { now: () => Date.now() });
    const pacer = fakePacer(true);
    const d = build(pacer, fakeCandidates(), { guardrails: capped });
    d.start();

    for (let i = 0; i < 3; i++) {
      bus.push(loopCueEnv({ ts: NOW + i }));
      await vi.advanceTimersByTimeAsync(20);
    }
    expect(backendCaller.call).not.toHaveBeenCalled();

    pacer.open();
    bus.push(loopCueEnv({ ts: NOW + 10 }));
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(d.state()).toBe("running");
    d.stop();
  });

  it("lets a user turn through while the pacer holds, and re-anchors on it", async () => {
    const pacer = fakePacer(true);
    const d = build(pacer, fakeCandidates());
    d.start();

    bus.push(env());
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(pacer.noteTurnStart).toHaveBeenCalledOnce();
    d.stop();
  });

  it("passes a proactive turn once the window has opened, re-anchoring on it", async () => {
    const pacer = fakePacer(false);
    const d = build(pacer, fakeCandidates());
    d.start();

    bus.push(proactiveEnv());
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(pacer.noteTurnStart).toHaveBeenCalledOnce();
    d.stop();
  });

  // The live turn anchors the gap, so a candidate arriving mid-turn keeps waiting after it ends.
  it("keeps a paced candidate that arrives during a live turn waiting once the turn ends", async () => {
    const pacer = fakePacer(false);
    const candidates = fakeCandidates();
    const d = build(pacer, candidates);
    const busyEdges: boolean[] = [];
    d.subscribeBusy((busy) => busyEdges.push(busy));
    d.start();

    bus.push(env({ ts: NOW }));
    await vi.advanceTimersByTimeAsync(20);
    expect(d.inFlight()).not.toBeNull();

    // The user turn anchored the window, so this candidate waits.
    bus.push(proactiveEnv({ ts: NOW + 1 }));
    await vi.advanceTimersByTimeAsync(20);
    callDeferred[0].resolve("ok");
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(d.inFlight()).toBeNull();
    expect(d.queue()).toEqual([expect.objectContaining({ ts: NOW + 1 })]);
    expect(busyEdges).toEqual([true, false]);
    expect(d.recentDrops()).toEqual([]);
    expect(candidates.held).toHaveBeenCalledWith(expect.any(String), ["gap"]);
    expect(candidates.end).not.toHaveBeenCalled();
    d.stop();
  });
});

describe("dispatcher — do-not-disturb gate", () => {
  let dndOn = true;
  let onTurnDropped: Mock<NonNullable<DispatcherDeps["onTurnDropped"]>>;
  let onTurnFailed: Mock<NonNullable<DispatcherDeps["onTurnFailed"]>>;
  let onTurnAdmitted: Mock<NonNullable<DispatcherDeps["onTurnAdmitted"]>>;

  function make(over: Partial<DispatcherDeps> = {}): Dispatcher {
    onTurnDropped = vi.fn<NonNullable<DispatcherDeps["onTurnDropped"]>>();
    onTurnFailed = vi.fn<NonNullable<DispatcherDeps["onTurnFailed"]>>();
    onTurnAdmitted = vi.fn<NonNullable<DispatcherDeps["onTurnAdmitted"]>>();
    dispatcher = createDispatcher({
      bus,
      renderer: renderer as never,
      backendCaller,
      guardrails,
      turnLog,
      hasOutstandingSpeech: () => false,
      addressedChain: createDefaultAddressedChain(),
      logger,
      peekConfig: () => PEEK_CONFIG,
      isDndOn: () => dndOn,
      onTurnDropped,
      onTurnFailed,
      onTurnAdmitted,
      ...over,
    });
    dispatcher.start();
    return dispatcher;
  }

  const timerCue = (ts = NOW): BusEnvelope => ({
    source: "timer_scheduler",
    event_name: "proactive.short_break",
    ts,
    payload: { cue_id: "short_break", label: "take a break" },
  });

  beforeEach(() => {
    dndOn = true;
  });

  it.each([
    ["timer_scheduler", "proactive.short_break"],
    ["screen_watcher", "proactive.screen_app_switched"],
    ["urgent_signal_source", "signals.urgent"],
    ["os_event_watcher", "time_milestone.first_activity"],
    ["os_event_watcher", "signals.batch"],
  ] as const)("holds %s %s while DND is on, recording no drop and never calling the backend", async (source, event_name) => {
    const d = make();
    const trigger: BusEnvelope = { source, event_name, ts: NOW, payload: {} };
    bus.push(trigger);
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).not.toHaveBeenCalled();
    expect(d.recentDrops()).toEqual([]);
    expect(onTurnDropped).not.toHaveBeenCalled();
    expect(onTurnAdmitted).not.toHaveBeenCalled();
    d.stop();
  });

  it.each([
    ["user_input_source", "user.text_submitted", { text: "hi" }],
    ["os_event_watcher", "proactive.head_pat", { cue_id: "head_pat", label: "head patted" }],
    ["addressed_source", "addressed.character", { from: "perlica", name: "Perlica", line: "hi" }],
    [
      "letters_source",
      "proactive.letter_thrown_away",
      {
        text: "Come sit with me by the window",
        written_at: NOW - 2 * 86_400_000,
        read_at: null,
        past: false,
      },
    ],
  ] as const)("lets %s %s through while a self-fired cue is held", async (source, event_name, payload) => {
    const d = make();
    // A held control cue proves the gate is active before the candidate is judged.
    bus.push(timerCue());
    await vi.advanceTimersByTimeAsync(20);
    expect(d.queue()).toContainEqual(
      expect.objectContaining({ event_name: "proactive.short_break" }),
    );

    bus.push({
      source,
      event_name,
      ts: NOW + 1,
      payload,
      ...(source === "user_input_source" ? { dnd_override: true } : {}),
    });
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(vi.mocked(backendCaller.call).mock.calls[0]![0].trigger.event_name).toBe(event_name);
    expect(d.recentDrops().some((r) => r.event_name === event_name)).toBe(false);
    d.stop();
  });

  it("holds a timer cue while DND is on, and sends it once DND is off", async () => {
    const d = make();
    bus.push(timerCue());
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();

    dndOn = false;
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(vi.mocked(backendCaller.call).mock.calls[0]![0].trigger.event_name).toBe(
      "proactive.short_break",
    );
    expect(d.recentDrops()).toEqual([]);
    d.stop();
  });

  it("returns a lock-waiting self-fired turn to the waiting list when DND turns on before the grant, and sends it once DND is off", async () => {
    dndOn = false;
    const waiting: Array<{ signal: AbortSignal; grant: () => void }> = [];
    const release = vi.fn();
    const turnGate = {
      acquire: (signal: AbortSignal) =>
        new Promise<void>((grant) => {
          waiting.push({ signal, grant });
          signal.addEventListener("abort", () => grant());
        }),
      release,
    };
    const d = make({ turnGate });
    bus.push(timerCue());
    await vi.advanceTimersByTimeAsync(20);
    expect(waiting).toHaveLength(1);

    dndOn = true;
    waiting[0]!.grant();
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).not.toHaveBeenCalled();
    expect(d.recentDrops()).toEqual([]);
    expect(onTurnFailed).not.toHaveBeenCalled();
    expect(d.state()).toBe("running");
    expect(release).toHaveBeenCalledOnce();

    dndOn = false;
    await vi.advanceTimersByTimeAsync(20);
    waiting[1]!.grant();
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();
    d.stop();
  });
});
