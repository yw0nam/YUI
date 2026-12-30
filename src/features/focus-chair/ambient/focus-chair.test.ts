import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Posture } from "../../../contract";
import type { ArmchairEvent, ArmchairPresentation } from "../../../renderer";
import { createFocusChair, type FocusChair } from "./focus-chair";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

/**
 * The window around the rule. `log` is one ordered list: the pushes, the gaze hold, and each
 * presentation the renderer takes up (it ignores one equal to the last).
 */
function setup(over: Partial<ReturnType<typeof freeWorld>> = {}) {
  const world = { ...freeWorld(), ...over };
  const log: string[] = [];
  const stage = new EventTarget();
  const listeners = new Set<(event: ArmchairEvent) => void>();
  const lineStarts = new Set<() => void>();
  const turnAdmitted = new Set<() => void>();
  let shown: string | null = null;
  let turnSinceDoze: boolean | undefined;
  let sat = false;
  let dozing: "light_doze" | "deep_doze" | null = null;
  const emit = (event: ArmchairEvent) => {
    if (event === "sat") sat = true;
    else if (event === "left" || event === "failed") {
      sat = false;
      shown = null;
      dozing = null;
    }
    for (const listener of listeners) listener(event);
  };
  chair = createFocusChair({
    isFocusOn: () => world.focus,
    canStartMotion: () =>
      world.posture === "standing" && !world.pinned && world.bodyFree && world.ambient,
    isConversationFree: () => world.conversationFree,
    isEntranceRunning: () => world.entrance,
    stage,
    onLineStart(cb) {
      lineStarts.add(cb);
      return () => lineStarts.delete(cb);
    },
    renderer: {
      setArmchair(presentation: ArmchairPresentation | null) {
        turnSinceDoze = presentation?.turnSinceDoze;
        const next =
          presentation &&
          `${presentation.rest}${presentation.reducedMotion ? " (reduced motion)" : ""}`;
        if (next === shown) return;
        shown = next;
        log.push(next ?? "stand up");
        // The renderer drops an ask it has not seated at once, and seats her when the body is its.
        if (next === null) {
          if (!sat) emit("left");
        } else if (!sat && world.seats) {
          emit("sat");
        }
        if (!presentation) return;
        if (presentation.rest === "watch") {
          if (dozing !== null) {
            dozing = null;
            if (world.reportsRest) emit("awake");
          }
        } else if (!presentation.reducedMotion) {
          dozing = presentation.rest;
          if (world.reportsRest) emit(presentation.rest);
        }
      },
      onArmchair(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    onTurnAdmitted(listener) {
      turnAdmitted.add(listener);
      return () => turnAdmitted.delete(listener);
    },
    talksInSleep: () => world.talksInSleep,
    sleepTalk: () => world.sleepTalk(),
    pushSit() {
      log.push("sit");
      world.posture = "sitting";
    },
    pushLeave() {
      log.push("leave");
      if (world.posture === "sitting") world.posture = "standing";
    },
    holdGazeDisabled() {
      log.push("gaze held");
      return () => log.push("gaze back");
    },
    reducedMotion: () => world.reducedMotion,
    isToolsActive: () => world.toolsActive,
    wakeFaces: () => ({ light: "surprised", deep: "sleepy" }),
  });
  return {
    world,
    log,
    press: () => stage.dispatchEvent(new Event("pointerdown")),
    admit: () => {
      for (const listener of turnAdmitted) listener();
    },
    turnSinceDoze: () => turnSinceDoze,
    emit,
    startLine: () => {
      for (const listener of lineStarts) listener();
    },
  };
}

const freeWorld = () => ({
  focus: true,
  posture: "standing" as Posture["state"],
  bodyFree: true,
  conversationFree: true,
  ambient: true,
  entrance: false,
  reducedMotion: false,
  pinned: false,
  seats: true,
  reportsRest: true,
  toolsActive: false,
  talksInSleep: false,
  sleepTalk: () => Promise.resolve(),
});

let chair: FocusChair | null = null;
const wait = (ms: number) => vi.advanceTimersByTime(ms);
const waitAsync = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** She has been free long enough to sit. */
const SAT_MS = 1_750;

describe("createFocusChair", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    chair?.dispose();
    chair = null;
    vi.useRealTimers();
  });

  it("seats her, then dozes lightly after 2 quiet minutes and deeply after 5", () => {
    const s = setup();
    wait(SAT_MS - 250);
    expect(s.log).toEqual([]);
    wait(250);
    wait(2 * MINUTE - 250);
    expect(s.log).toEqual(["watch", "sit"]);
    wait(250);
    wait(3 * MINUTE - 250);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    wait(MINUTE);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze", "deep_doze"]);
  });

  it("stays awake while tools are active and dozes 2 min after they end", () => {
    const s = setup({ toolsActive: true });
    wait(SAT_MS + 5 * MINUTE);
    expect(s.log).toEqual(["watch", "sit"]);
    s.world.toolsActive = false;
    wait(2 * MINUTE - 250);
    expect(s.log).toEqual(["watch", "sit"]);
    wait(250);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
  });

  it("holds the light doze for a 500 ms notice beat and wakes silently into watching when tools open", async () => {
    let talks = 0;
    const s = setup({
      talksInSleep: true,
      sleepTalk: () => {
        talks += 1;
        return Promise.resolve();
      },
    });
    await waitAsync(SAT_MS + 2 * MINUTE);
    expect([talks, s.log]).toEqual([1, ["watch", "sit", "gaze held", "light_doze"]]);
    s.world.toolsActive = true;
    await waitAsync(250);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    await waitAsync(250);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    await waitAsync(250);
    expect([s.log, s.turnSinceDoze(), talks, chair?.isDozing()]).toEqual([
      ["watch", "sit", "gaze held", "light_doze", "gaze back", "watch"],
      true,
      1,
      false,
    ]);
  });

  it("keeps the light doze across the deep doze deadline while the notice beat runs", async () => {
    let talks = 0;
    const s = setup({
      talksInSleep: true,
      sleepTalk: () => {
        talks += 1;
        return Promise.resolve();
      },
    });
    await waitAsync(SAT_MS + 2 * MINUTE);
    await waitAsync(3 * MINUTE - 500);
    s.world.toolsActive = true;
    await waitAsync(500);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    await waitAsync(250);
    expect([s.log, s.turnSinceDoze(), talks]).toEqual([
      ["watch", "sit", "gaze held", "light_doze", "gaze back", "watch"],
      true,
      1,
    ]);
  });

  it("wakes from the deep doze after a 500 ms notice beat when tools open", async () => {
    let talks = 0;
    const s = setup({
      talksInSleep: true,
      sleepTalk: () => {
        talks += 1;
        return Promise.resolve();
      },
    });
    await waitAsync(SAT_MS + 5 * MINUTE);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze", "deep_doze"]);
    const dozeTalks = talks;
    s.world.toolsActive = true;
    await waitAsync(250);
    await waitAsync(250);
    await waitAsync(250);
    expect([s.log, s.turnSinceDoze(), talks]).toEqual([
      ["watch", "sit", "gaze held", "light_doze", "deep_doze", "gaze back", "watch"],
      true,
      dozeTalks,
    ]);
  });

  it("wakes from a doze the renderer has not reported yet when tools open", async () => {
    const s = setup({ reportsRest: false });
    await waitAsync(SAT_MS + 2 * MINUTE);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    s.world.toolsActive = true;
    await waitAsync(750);
    expect([s.log, s.turnSinceDoze()]).toEqual([
      ["watch", "sit", "gaze held", "light_doze", "gaze back", "watch"],
      true,
    ]);
  });

  it("keeps her dozing when tools close inside the notice beat", async () => {
    const s = setup();
    await waitAsync(SAT_MS + 2 * MINUTE);
    s.world.toolsActive = true;
    await waitAsync(250);
    s.world.toolsActive = false;
    await waitAsync(MINUTE);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    expect(chair?.isDozing()).toBe(true);
  });

  it("says no sleep-talk line for a doze event while tools are active", async () => {
    let talks = 0;
    const s = setup({
      reportsRest: false,
      talksInSleep: true,
      sleepTalk: () => {
        talks += 1;
        return Promise.resolve();
      },
    });
    await waitAsync(SAT_MS + 2 * MINUTE);
    s.world.toolsActive = true;
    s.emit("light_doze");
    s.emit("deep_doze");

    expect(talks).toBe(0);
  });

  it("lets a turn wake her normally when it arrives inside the notice beat", async () => {
    let talks = 0;
    const s = setup({
      talksInSleep: true,
      sleepTalk: () => {
        talks += 1;
        return Promise.resolve();
      },
    });
    await waitAsync(SAT_MS + 2 * MINUTE);
    const dozeTalks = talks;
    s.world.toolsActive = true;
    await waitAsync(250);
    s.admit();
    await waitAsync(500);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    await waitAsync(750);
    expect([s.log, s.turnSinceDoze(), talks]).toEqual([
      ["watch", "sit", "gaze held", "light_doze", "gaze back", "watch"],
      true,
      dozeTalks,
    ]);
  });

  it("wakes her for a turn and starts the quiet time again when it ends", async () => {
    const s = setup();
    await waitAsync(SAT_MS + 3 * MINUTE);
    s.world.conversationFree = false;
    await waitAsync(10 * SECOND);
    s.world.conversationFree = true;
    await waitAsync(2 * MINUTE);
    expect(s.log).toEqual([
      "watch",
      "sit",
      "gaze held",
      "light_doze",
      "gaze back",
      "watch",
      "gaze held",
      "light_doze",
    ]);
  });

  it("wakes her for a press on her", () => {
    const s = setup();
    wait(SAT_MS + 6 * MINUTE);
    s.press();
    wait(250);
    expect(s.log).toEqual([
      "watch",
      "sit",
      "gaze held",
      "light_doze",
      "deep_doze",
      "gaze back",
      "watch",
    ]);
  });

  it("tells a press that wakes her from the deep doze from any other press", async () => {
    const s = setup({ reportsRest: false });
    const told: Array<boolean | undefined> = [];
    const press = () => {
      s.press();
      told.push(chair?.pressWokeFromDeep());
    };

    await waitAsync(SAT_MS);
    press();
    await waitAsync(2 * MINUTE);
    press();
    s.emit("light_doze");
    press();
    await waitAsync(5 * MINUTE);
    press();
    await waitAsync(250);
    s.emit("deep_doze");
    press();
    s.emit("awake");
    press();

    expect(told).toEqual([false, false, false, true, true, false]);
  });

  it("tells a wake by a turn, however short, from a wake by a press", async () => {
    const s = setup();
    await waitAsync(SAT_MS + 3 * MINUTE);
    const told = [s.turnSinceDoze()];
    s.world.conversationFree = false;
    await waitAsync(SECOND);
    s.world.conversationFree = true;
    await waitAsync(SECOND);
    told.push(s.turnSinceDoze());
    await waitAsync(3 * MINUTE);
    told.push(s.turnSinceDoze());
    s.press();
    await waitAsync(250);
    told.push(s.turnSinceDoze());
    expect(told).toEqual([false, true, false, false]);
  });

  it("wakes her for a line of hers, voice or no voice, and counts the quiet from it", () => {
    const s = setup();
    wait(SAT_MS + 3 * MINUTE);
    s.startLine();
    wait(2 * MINUTE);
    expect(s.log).toEqual([
      "watch",
      "sit",
      "gaze held",
      "light_doze",
      "gaze back",
      "watch",
      "gaze held",
      "light_doze",
    ]);
  });

  it("stands her up when the Focus ends while she dozes, and reports it once she is out", () => {
    const s = setup();
    wait(SAT_MS + 3 * MINUTE);
    s.world.focus = false;
    wait(5 * SECOND);
    s.emit("left");
    wait(10 * SECOND);
    expect(s.log).toEqual([
      "watch",
      "sit",
      "gaze held",
      "light_doze",
      "gaze back",
      "stand up",
      "leave",
    ]);
  });

  it("keeps her in the chair, awake, when a Focus starts again while she stands up", () => {
    const s = setup();
    wait(SAT_MS + 3 * MINUTE);
    s.world.focus = false;
    wait(SECOND);
    s.world.focus = true;
    wait(SECOND);
    expect(s.log).toEqual([
      "watch",
      "sit",
      "gaze held",
      "light_doze",
      "gaze back",
      "stand up",
      "watch",
    ]);
  });

  it.each([
    ["no Focus runs", { focus: false }, { focus: true }],
    ["she sits on a window", { posture: "sitting" as const }, { posture: "standing" as const }],
    ["a pin still holds her", { pinned: true }, { pinned: false }],
    ["her body is busy", { bodyFree: false }, { bodyFree: true }],
    ["another clip holds her body", { ambient: false }, { ambient: true }],
    ["the Entrance runs", { entrance: true }, { entrance: false }],
  ])("waits while %s, then sits after a settle", (_, blocked, free) => {
    const s = setup(blocked);
    wait(MINUTE);
    expect(s.log).toEqual([]);
    Object.assign(s.world, free);
    wait(SAT_MS - 250);
    expect(s.log).toEqual([]);
    wait(250);
    expect(s.log).toEqual(["watch", "sit"]);
  });

  it("withdraws the ask when her body gets busy before she sits, and asks again after a settle", () => {
    const s = setup({ seats: false });
    wait(SAT_MS);
    s.world.bodyFree = false;
    wait(250);
    s.world.bodyFree = true;
    wait(SAT_MS);
    expect(s.log).toEqual(["watch", "stand up", "watch"]);
  });

  it("starts the settle over when she is busy inside it", () => {
    const s = setup();
    wait(SECOND);
    s.world.bodyFree = false;
    wait(250);
    s.world.bodyFree = true;
    wait(SAT_MS - 250);
    expect(s.log).toEqual([]);
    wait(250);
    expect(s.log).toEqual(["watch", "sit"]);
  });

  it("sits her again once she stands, after she was taken out of the chair", () => {
    const s = setup();
    wait(SAT_MS);
    s.world.posture = "dragging";
    s.emit("left");
    wait(MINUTE);
    expect(s.log).toEqual(["watch", "sit", "leave"]);
    s.world.posture = "standing";
    wait(SAT_MS);
    expect(s.log).toEqual(["watch", "sit", "leave", "watch", "sit"]);
  });

  it("leaves her standing after the chair failed, until the next Focus", () => {
    const s = setup();
    wait(SAT_MS);
    s.emit("failed");
    wait(MINUTE);
    expect(s.log).toEqual(["watch", "sit", "leave"]);
    s.world.focus = false;
    wait(SECOND);
    s.world.focus = true;
    wait(SAT_MS);
    expect(s.log).toEqual(["watch", "sit", "leave", "watch", "sit"]);
  });

  it("stops its tick and gives the gaze back when it is disposed", () => {
    const s = setup();
    wait(SAT_MS + 3 * MINUTE);
    chair?.dispose();
    chair = null;
    wait(10 * MINUTE);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze", "gaze back"]);
  });

  it("says one sleep-talk line at a doze event, stays dozing through it, and wakes after the stir of a 0.5 s turn", async () => {
    let talks = 0;
    let settleTalk!: () => void;
    const s = setup({
      talksInSleep: true,
      sleepTalk: () => {
        talks += 1;
        return new Promise<void>((resolve) => {
          settleTalk = resolve;
        });
      },
    });
    await waitAsync(SAT_MS + 2 * MINUTE);
    s.world.conversationFree = false;
    await waitAsync(500);
    expect([talks, s.log]).toEqual([1, ["watch", "sit", "gaze held", "light_doze"]]);

    settleTalk();
    await vi.advanceTimersByTimeAsync(0);
    s.admit();
    await waitAsync(500);
    s.world.conversationFree = true;
    await waitAsync(500);
    expect([s.log, chair?.isDozing(), talks]).toEqual([
      ["watch", "sit", "gaze held", "light_doze"],
      true,
      1,
    ]);
    await waitAsync(500);
    expect([s.log, s.turnSinceDoze()]).toEqual([
      ["watch", "sit", "gaze held", "light_doze", "gaze back", "watch"],
      true,
    ]);
  });

  it("wakes her at the next tick for a reply line that starts inside the stir", async () => {
    const s = setup({ talksInSleep: true });
    await waitAsync(SAT_MS + 2 * MINUTE);
    s.admit();
    await waitAsync(500);
    s.startLine();
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    await waitAsync(250);
    expect([s.log, s.turnSinceDoze(), chair?.isDozing()]).toEqual([
      ["watch", "sit", "gaze held", "light_doze", "gaze back", "watch"],
      true,
      false,
    ]);
  });

  it("reports whether she dozes until awake or leaving, and onAwake with what ended", async () => {
    const s = setup({ talksInSleep: true });
    const heard: Array<"light" | "deep" | null> = [];
    chair?.onAwake((depth) => heard.push(depth));
    expect(chair?.isDozing()).toBe(false);
    await waitAsync(SAT_MS);
    expect(chair?.isDozing()).toBe(false);
    await waitAsync(2 * MINUTE - 250);
    expect(chair?.isDozing()).toBe(false);
    await waitAsync(250);
    expect(chair?.isDozing()).toBe(true);
    await waitAsync(3 * MINUTE);
    expect(chair?.isDozing()).toBe(true);
    s.admit();
    await waitAsync(250);
    expect(chair?.isDozing()).toBe(true);
    await waitAsync(SECOND);
    expect(chair?.isDozing()).toBe(false);
    expect(heard).toEqual(["deep"]);
    await waitAsync(2 * MINUTE + 250);
    expect(chair?.isDozing()).toBe(true);
    s.emit("left");
    expect(chair?.isDozing()).toBe(false);
    expect(heard).toEqual(["deep", null]);
  });

  it("says no sleep-talk line for a deep_doze event after a press woke her from the nod", async () => {
    let talks = 0;
    const s = setup({
      talksInSleep: true,
      sleepTalk: () => {
        talks += 1;
        return Promise.resolve();
      },
    });
    await waitAsync(SAT_MS + 2 * MINUTE);
    expect(talks).toBe(1);
    s.press();
    await waitAsync(250);
    s.emit("deep_doze");
    expect(talks).toBe(1);
  });

  it("keeps the light doze through a stir that reaches the deep doze deadline", async () => {
    const s = setup({ talksInSleep: true });
    await waitAsync(SAT_MS + 2 * MINUTE);
    await waitAsync(3 * MINUTE - 500);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    s.admit();
    await waitAsync(500);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    await waitAsync(1000);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze", "gaze back", "watch"]);
  });

  it("wakes at the next tick for a turn admitted right after a press", async () => {
    const s = setup({ talksInSleep: true });
    await waitAsync(SAT_MS + 2 * MINUTE);
    s.press();
    s.admit();
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    await waitAsync(250);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze", "gaze back", "watch"]);
  });

  it("keeps the stir when a deep_doze event arrives inside it", async () => {
    const s = setup({ talksInSleep: true });
    await waitAsync(SAT_MS + 2 * MINUTE);
    s.admit();
    await waitAsync(500);
    s.emit("deep_doze");
    await waitAsync(250);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    await waitAsync(1000);
    expect([s.log, s.turnSinceDoze()]).toEqual([
      ["watch", "sit", "gaze held", "light_doze", "gaze back", "watch"],
      true,
    ]);
  });

  it("wakes at the next tick for busy speech after a sleep-talk line with no turn ended", async () => {
    let settleTalk!: () => void;
    const s = setup({
      talksInSleep: true,
      sleepTalk: () =>
        new Promise<void>((resolve) => {
          settleTalk = resolve;
        }),
    });
    await waitAsync(SAT_MS + 2 * MINUTE);
    s.world.conversationFree = false;
    await waitAsync(500);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze"]);
    settleTalk();
    await vi.advanceTimersByTimeAsync(0);
    await waitAsync(250);
    expect(s.log).toEqual(["watch", "sit", "gaze held", "light_doze", "gaze back", "watch"]);
  });

  it("says no sleep-talk line for a doze event while the conversation is busy", async () => {
    let talks = 0;
    const s = setup({
      talksInSleep: true,
      sleepTalk: () => {
        talks += 1;
        return Promise.resolve();
      },
    });
    await waitAsync(SAT_MS + 2 * MINUTE);
    expect(talks).toBe(1);
    s.world.conversationFree = false;
    s.emit("deep_doze");
    expect(talks).toBe(1);
  });

  it("no doze is told before she is in the chair", () => {
    setup({ seats: false });
    wait(3 * MINUTE);
    expect(chair?.doze()).toBeNull();
  });

  it("tells her last doze from when it began, and forgets it once she leaves the chair", () => {
    vi.setSystemTime(0);
    const s = setup();
    const told: unknown[] = [];
    const tell = () => {
      const doze = chair?.doze();
      told.push(
        doze
          ? {
              since: Math.floor(doze.since / MINUTE),
              wokeAt: doze.wokeAt === null ? null : Math.floor(doze.wokeAt / MINUTE),
            }
          : null,
      );
    };
    wait(SAT_MS + MINUTE);
    tell();
    wait(3 * MINUTE);
    tell();
    s.press();
    wait(MINUTE);
    tell();
    wait(3 * MINUTE);
    tell();
    s.world.focus = false;
    wait(SECOND);
    tell();
    s.emit("left");
    tell();
    expect(told).toEqual([
      null,
      { since: 2, wokeAt: null },
      { since: 2, wokeAt: 4 },
      { since: 6, wokeAt: null },
      { since: 6, wokeAt: 8 },
      null,
    ]);
  });

  it("never dozes under reduced motion", () => {
    const s = setup({ reducedMotion: true });
    wait(SAT_MS + 6 * MINUTE);
    expect(s.log).toEqual(["watch (reduced motion)", "sit"]);
    expect(chair?.doze()).toBeNull();
  });
});
