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
  let shown: string | null = null;
  let turnSinceDoze: boolean | undefined;
  let sat = false;
  const emit = (event: ArmchairEvent) => {
    sat = event === "sat";
    if (!sat) shown = null;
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
      },
      onArmchair(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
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
  });
  return {
    world,
    log,
    press: () => stage.dispatchEvent(new Event("pointerdown")),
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
});

let chair: FocusChair | null = null;
const wait = (ms: number) => vi.advanceTimersByTime(ms);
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

  it("wakes her for a turn and starts the quiet time again when it ends", () => {
    const s = setup();
    wait(SAT_MS + 3 * MINUTE);
    s.world.conversationFree = false;
    wait(10 * SECOND);
    s.world.conversationFree = true;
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

  it("tells a wake by a turn, however short, from a wake by a press", () => {
    const s = setup();
    wait(SAT_MS + 3 * MINUTE);
    const told = [s.turnSinceDoze()];
    s.world.conversationFree = false;
    wait(SECOND);
    s.world.conversationFree = true;
    wait(SECOND);
    told.push(s.turnSinceDoze());
    wait(3 * MINUTE);
    told.push(s.turnSinceDoze());
    s.press();
    wait(250);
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

  it("tells the doze depth: null while she watches, light after 2 quiet minutes, deep after 5, held as a turn wakes her and null once she is up", () => {
    const s = setup();
    expect(chair?.dozeDepth()).toBeNull();
    wait(SAT_MS);
    expect(chair?.dozeDepth()).toBeNull();
    wait(2 * MINUTE - 250);
    expect(chair?.dozeDepth()).toBeNull();
    wait(250);
    expect(chair?.dozeDepth()).toBe("light");
    wait(3 * MINUTE);
    expect(chair?.dozeDepth()).toBe("deep");
    s.world.conversationFree = false;
    wait(250);
    expect(chair?.dozeDepth()).toBe("deep");
    wait(2 * SECOND);
    expect(chair?.dozeDepth()).toBeNull();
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
