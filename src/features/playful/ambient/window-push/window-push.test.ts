/** window-push.test.ts — kicking and pushing a YUI window aside: clips, contacts and the slide. */

import { describe, expect, it } from "vitest";
import type { ScreenRect } from "../../../../contract";
import type { ScreenMonitor } from "../../../../io/window/geometry/screen-geometry";
import {
  createPushScene,
  FAR_SETTINGS,
  LAPTOP_MONITOR,
  MONITOR,
  RIGHT_MONITOR,
  SETTINGS_FRAME,
  STEP_MS,
  type TargetSpec,
  THREADS_FRAME,
  UPPER_LEFT_MONITOR,
  UPPER_RIGHT_MONITOR,
} from "./test-helpers";

const harness = createPushScene;

describe("createWindowPush", () => {
  it("moves the window only from the contact frame on, away from her, and it stays", async () => {
    const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });

    expect(await h.push.kickSettings("settings")).toBe(true);
    await h.flush();

    // She walked to Settings' left edge: 1000 - 0.68 m - her 150 pt feet offset.
    expect(h.walkedTo).toEqual([714]);
    expect(h.played).toEqual([
      { id: "walk", mirror: false },
      { id: "idle", mirror: false },
      { id: "window_kick", mirror: true },
    ]);

    // The kick's contact is frame 36 at 30 fps: 1.2 s. Before it the window has not moved.
    await h.advance(1200);
    expect(h.x("settings")).toBe(1000);
    expect(h.written("settings")).toEqual([]);

    // Crossing the contact frame starts the 700 ms slide: 420 pt right, ease-out cubic.
    await h.advance(STEP_MS);
    expect(h.x("settings")).toBe(1000);
    await h.advance(700);
    expect(h.x("settings")).toBe(1420);
    const xs = h.written("settings");
    expect(xs[0]).toBeGreaterThan(1000);
    expect(xs.at(-1)).toBe(1420);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));

    // The clip plays out and the window stays where it landed.
    await h.advance(6000);
    expect(h.x("settings")).toBe(1420);
    expect(h.written("settings").at(-1)).toBe(1420);
    // The cursor is only read while the button is down.
    expect(h.cursorReads).toEqual([]);
  });

  it("calls onDone once, after the clip, with what played", async () => {
    const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });

    expect(await h.push.kickSettings("settings")).toBe(true);
    await h.flush();

    expect(h.faces).toEqual(["angry"]);
    expect(h.marks).toEqual(["anger"]);
    // Nothing is reported while the clip still plays.
    await h.advance(6900);
    expect(h.done).toEqual([]);
    expect(h.releasedFaces).toEqual([]);

    await h.advance(100);
    expect(h.done).toEqual([
      {
        windowLabel: "settings",
        clip: "kick",
        cause: "settings_opened",
        reacted: { face: "angry", motion: "window_kick" },
      },
    ]);
    // The face is given back and the hit test is released before onDone fires.
    expect(h.snapshots).toEqual([
      {
        done: {
          windowLabel: "settings",
          clip: "kick",
          cause: "settings_opened",
          reacted: { face: "angry", motion: "window_kick" },
        },
        held: false,
        moving: false,
        faceReleased: true,
      },
    ]);
    await h.advance(2000);
    expect(h.done).toHaveLength(1);
  });

  it("kicks the side she was sent to when the other side is walkable from where she appeared", async () => {
    // Laptop below two screens; Settings on the left one clear of the laptop: she appears on its right
    // in the clear floor segment, from where its left side is walkable too.
    const h = harness({
      targets: [{ label: "settings", listed: { x: -800, y: -896, width: 500, height: 712 } }],
      monitors: [LAPTOP_MONITOR, UPPER_LEFT_MONITOR, UPPER_RIGHT_MONITOR],
      pet: { x: 500, y: 757, width: 300, height: 400 },
    });
    expect(await h.push.kickSettings("settings")).toBe(true);
    await h.flush();

    expect(h.walkedTo).toEqual([]);
    expect(h.timeline).toEqual([
      "hold",
      "abort-travel",
      "release",
      "vanish",
      "move -314,-360",
      "appear",
    ]);
    expect([h.petFrame.x, h.petFrame.y]).toEqual([-314, -360]);

    await h.advance(7000);
    expect(h.timeline).toEqual([
      "hold",
      "abort-travel",
      "release",
      "vanish",
      "move -314,-360",
      "appear",
      "hold-off",
    ]);
    const written = h.written("settings");
    expect(written.length).toBeGreaterThan(0);
    expect(written.at(-1)).toBe(-1042);
    expect(h.x("settings")).toBe(-1042);
    expect(h.done).toEqual([
      {
        windowLabel: "settings",
        clip: "kick",
        cause: "settings_opened",
        reacted: { face: "angry", motion: "window_kick" },
      },
    ]);
  });

  it("kicks a window that hangs a little too high from the floor and stays beside it", async () => {
    // Lower edge at 810, her kick foot at 1040 − 0.96 m × 200 pt/m = 848: a miss of 38 pt, within 15 % of 300.
    const h = harness({
      targets: [{ label: "settings", listed: { x: 1000, y: 300, width: 500, height: 510 } }],
    });
    expect(await h.push.kickSettings("settings")).toBe(true);
    await h.flush();
    await h.advance(7000);

    expect(h.timeline).toEqual(["hold", "abort-travel", "release", "walk", "hold-off"]);
    expect(h.walkedTo).toEqual([714]);
    expect([h.petFrame.x, h.petFrame.y]).toEqual([714, 680]);
    expect(h.drops).toEqual([]);
    expect(h.isHidden()).toBe(false);
    expect(h.isHeld()).toBe(false);
    expect(h.x("settings")).toBe(1420);
    expect(h.done).toHaveLength(1);
  });

  type ContactCase = {
    name: string;
    /** Starts from a Settings kick; else an idle push of the Threads window. */
    kick: boolean;
    /** "start": focused before the plan; "contact": focused only from just before contact. */
    focused?: "start" | "contact";
    fullscreen?: boolean;
    button?: boolean;
  };

  it.each<ContactCase>([
    {
      name: "a pressed button on the focused Settings window",
      kick: true,
      focused: "start",
      button: true,
    },
    { name: "a fullscreen window", kick: true, fullscreen: true },
    { name: "a focused window at idle", kick: false, focused: "contact" },
  ])("$name at contact: the clip plays on and nothing moves or is reported", async ({
    kick,
    focused,
    fullscreen,
    button,
  }) => {
    const h = harness({
      targets: kick
        ? [{ label: "settings", listed: SETTINGS_FRAME, focused: focused === "start" }]
        : [{ label: "threads", listed: THREADS_FRAME }],
    });
    const label = kick ? "settings" : "threads";
    const started = kick ? await h.push.kickSettings("settings") : await h.push.pushNearby("kick");
    expect(started).toBe(true);
    await h.flush();

    // Just before the contact frame (1.2 s) the user has the window.
    await h.advance(1100);
    if (button) {
      h.setCursor(1250, 400);
      h.setButton(true);
    }
    if (focused === "contact") h.target(label).focused = true;
    if (fullscreen) h.target(label).fullscreen = true;
    await h.advance(900);

    expect(h.x(label)).toBe(kick ? 1000 : 900);
    expect(h.written(label)).toEqual([]);

    // The clip plays on to its end; onDone fires only for a window that moved.
    await h.advance(5200);
    expect(h.played.filter((p) => p.id === "window_kick")).toHaveLength(1);
    expect(h.done).toEqual([]);
  });
});

it.each<["x" | "y"]>([
  ["x"],
  ["y"],
])("a foreign frame moved in %s during the slide stops the writes", async (axis) => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  // Contact at 1.2 s; 300 ms into the slide the window is part-way.
  await h.advance(1200);
  await h.advance(STEP_MS);
  await h.advance(300);
  const written = h.written("settings");
  const at = h.x("settings");
  expect(written.length).toBeGreaterThan(0);
  expect(at).toBeLessThan(1420);

  // Someone moves the window: the next frame is far outside the written span.
  if (axis === "x") h.target("settings").outer.x = at + 200;
  else h.target("settings").outer.y = 350;
  await h.advance(1000);

  expect(h.written("settings")).toEqual(written);
  expect(h.x("settings")).toBe(axis === "x" ? at + 200 : at);

  // Her clip plays on; the window stays where it was put.
  await h.advance(5000);
  expect(h.x("settings")).toBe(axis === "x" ? at + 200 : at);
  expect(h.done).toHaveLength(1);
});

it("a drag ends the push and releases her hold, face, mark and hit test", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  expect(h.holds).toEqual([
    {
      holder: "window-push",
      on: true,
      opts: expect.objectContaining({ endsOnDrag: true, onAbort: expect.any(Function) }),
    },
  ]);
  expect(h.faces).toEqual(["angry"]);
  expect(h.marks).toEqual(["anger"]);
  expect(h.hitTestMoves.at(-1)).toBe(true);

  await h.advance(500);
  await h.abort("drag");
  await h.flush();

  expect(h.isHeld()).toBe(false);
  expect(h.releasedFaces).toEqual(["angry"]);
  expect(h.hitTestMoves.at(-1)).toBe(false);

  // The window stays where it is and nothing is reported.
  await h.advance(8000);
  expect(h.x("settings")).toBe(1000);
  expect(h.written("settings")).toEqual([]);
  expect(h.done).toEqual([]);
});

it("a mover while she is vanished to the window leaves her visible where the mover has her", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: FAR_SETTINGS }],
    monitors: [MONITOR, RIGHT_MONITOR],
  });
  h.deferVanish();
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  expect(h.isHidden()).toBe(true);

  // The mover takes her window while she is vanished.
  h.abort("drag");
  h.petFrame.x = 900;
  h.petFrame.y = 500;
  h.releaseVanish();
  await h.flush();

  expect(h.events).toEqual(["vanish", "appear"]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([900, 500]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.hitTestMoves.at(-1)).toBe(false);
  expect(h.done).toEqual([]);
});

it("a button pressed during the slide stops the writes", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  await h.advance(1200);
  await h.advance(STEP_MS);
  await h.advance(300);
  const written = h.written("settings");
  const at = h.x("settings");
  expect(written.length).toBeGreaterThan(0);
  expect(at).toBeLessThan(1420);

  h.setCursor(1450, 400);
  h.setButton(true);
  await h.advance(1000);

  expect(h.written("settings")).toEqual(written);
  expect(h.x("settings")).toBe(at);

  await h.advance(5000);
  expect(h.x("settings")).toBe(at);
  expect(h.done).toHaveLength(1);
});

it("a press outside the window held from before the contact does not stop the slide", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    cursor: { x: 100, y: 100 },
    button: true,
  });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  await h.advance(1200);
  await h.advance(800);

  expect(h.x("settings")).toBe(1420);
  expect(h.written("settings").at(-1)).toBe(1420);
  expect(h.cursorReads.length).toBeGreaterThan(0);
  expect(h.cursorReads.every((fresh) => fresh)).toBe(true);
});

it("a button held elsewhere stops the slide once the window moves under the cursor", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    cursor: { x: 1600, y: 400 },
    button: true,
  });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  // At contact the window is 1000..1500, so the held button is not on it.
  await h.advance(1200);
  await h.advance(800);
  const stoppedAt = h.x("settings");
  expect(stoppedAt).toBeGreaterThan(1100);
  expect(stoppedAt).toBeLessThan(1420);
  const written = h.written("settings");

  // Once the window slid under the cursor, no more writes come.
  await h.advance(1000);
  expect(h.written("settings")).toEqual(written);
  expect(h.x("settings")).toBe(stoppedAt);
});

it("an abort while a cursor read is pending writes no position after it", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  await h.advance(1200);
  await h.advance(STEP_MS);
  await h.advance(300);
  const written = h.written("settings");
  expect(written.length).toBeGreaterThan(0);

  h.deferCursorRead();
  h.setButton(true);
  h.setCursor(100, 100);
  h.tick(STEP_MS);
  await h.flush();
  expect(h.cursorReads.length).toBeGreaterThan(0);

  h.setSuspended(true);
  await h.flush();
  h.releaseCursorRead();
  await h.flush();

  expect(h.written("settings")).toEqual(written);
  expect(h.x("settings")).toBe(written.at(-1));
});

it("plays the push in and out with the sweat mark on her floor", async () => {
  // Threads is listed 8 pt smaller on each side than its outer frame.
  const threads: TargetSpec = {
    label: "threads",
    listed: { x: 908, y: 300, width: 500, height: 680 },
    outer: { x: 900, y: 300, width: 516, height: 680 },
  };
  const push = harness({ targets: [threads] });
  expect(await push.push.pushNearby("push")).toBe(true);
  await push.flush();

  // She walked to the free side; the push starts with the in clip.
  expect(push.walkedTo).toEqual([622]);
  expect(push.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_push_in", mirror: true },
  ]);
  expect(push.faces).toEqual([]);
  expect(push.marks).toEqual([]);

  // The out clip starts at 3.0 s with no idle clip between them; its contact frame 19
  // (0.633 s) starts a 300 pt slide from the outer frame.
  await push.advance(3600);
  expect(push.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_push_in", mirror: true },
    { id: "window_push_out", mirror: true },
  ]);
  expect(push.written("threads")).toEqual([]);
  await push.advance(50);
  await push.advance(700);
  expect(push.x("threads")).toBe(1200);
  expect(push.marks).toEqual([]);

  // The sweat mark shows at the brow wipe: frame 72, 2.4 s into the out clip.
  await push.advance(1100);
  expect(push.marks).toEqual(["sweat"]);
  expect(push.faces).toEqual([]);

  // The out clip ends at 8.0 s: the window stays and the idle push is reported once.
  await push.advance(2600);
  expect(push.x("threads")).toBe(1200);
  expect(push.done).toEqual([
    { windowLabel: "threads", clip: "push", cause: "idle", reacted: { motion: "window_push_out" } },
  ]);
});

it("an idle push takes a place on her floor only", async () => {
  const offFloor = harness({
    targets: [{ label: "threads", listed: { x: 900, y: 300, width: 500, height: 680 } }],
    pet: { x: 500, y: 600, width: 300, height: 400 },
  });
  expect(await offFloor.push.pushNearby("push")).toBe(false);
  await offFloor.flush();
  expect(offFloor.played).toEqual([]);
  expect(offFloor.events).toEqual([]);
});

it("an idle kick keeps its angry face and mark", async () => {
  const kick = harness({
    targets: [{ label: "threads", listed: { x: 900, y: 300, width: 500, height: 680 } }],
  });
  expect(await kick.push.pushNearby("kick")).toBe(true);
  await kick.flush();
  expect(kick.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_kick", mirror: true },
  ]);
  expect(kick.faces).toEqual(["angry"]);
  expect(kick.marks).toEqual(["anger"]);
});

it("adds one heave between the push clips for a window wider than 900 pt, with no idle clip", async () => {
  const h = harness({
    targets: [{ label: "threads", listed: { x: 900, y: 300, width: 920, height: 680 } }],
  });
  expect(await h.push.pushNearby("push")).toBe(true);
  await h.flush();
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_push_in", mirror: true },
  ]);

  // The in clip ends at 3.0 s; the heave plays once between the brace and the shove.
  await h.advance(3000);
  expect(h.played.map((p) => p.id)).toEqual([
    "walk",
    "idle",
    "window_push_in",
    "window_push_heave",
  ]);
  await h.advance(3600);
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_push_in", mirror: true },
    { id: "window_push_heave", mirror: true },
    { id: "window_push_out", mirror: true },
  ]);

  // The out clip's contact frame (19) starts the slide at 7.23 s.
  await h.advance(600);
  expect(h.written("threads")).toEqual([]);
  await h.advance(100);
  await h.advance(700);
  expect(h.x("threads")).toBe(1200);

  // The out clip ends at 11.6 s and the push is reported once.
  await h.advance(4000);
  expect(h.played.slice(0, 5).map((p) => p.id)).toEqual([
    "walk",
    "idle",
    "window_push_in",
    "window_push_heave",
    "window_push_out",
  ]);
  expect(h.done).toEqual([
    { windowLabel: "threads", clip: "push", cause: "idle", reacted: { motion: "window_push_out" } },
  ]);
});

it("lets a seat or a peek go first, waits for her posture to clear before the first clip, and does nothing with no plan", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    peekActive: true,
    perched: true,
  });
  const started = h.push.kickSettings("settings");
  await h.flush();

  // She is held, waits out a travel, lets the seat go first, then leaves the peek.
  expect(h.calls).toEqual(["hold", "abort-travel", "release", "peek-exit"]);
  expect(h.played).toEqual([]);

  // A held posture holds the first clip back.
  h.tick(STEP_MS);
  await h.flush();
  expect(h.played).toEqual([]);
  expect(h.isHeld()).toBe(true);

  h.setPerched(false);
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  expect(h.played).toEqual([{ id: "window_kick", mirror: true }]);

  // With no plan nothing touches her: no hold and no release.
  const none = harness({ targets: [], peekActive: true, perched: true });
  expect(await none.push.kickSettings("settings")).toBe(false);
  await none.flush();
  expect(none.calls).toEqual([]);
  expect(none.hitTestMoves).toEqual([]);
});

it.each<"kick" | "push">([
  "kick",
  "push",
])("leaves a seated character alone when there is no target with room (%s)", async (clip) => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME, fullscreen: true }],
    seat: "window",
    pet: { x: 500, y: 480, width: 300, height: 400 },
  });
  const started = clip === "kick" ? h.push.kickSettings("settings") : h.push.pushNearby("push");
  expect(await started).toBe(false);
  await h.flush();

  expect(h.timeline).toEqual([]);
  expect(h.drops).toEqual([]);
  expect(h.events).toEqual([]);
  expect(h.holds).toEqual([]);
  expect(h.isHeld()).toBe(false);
  expect(h.isSeated()).toBe(true);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([500, 480]);
});

it.each<{ name: string; allowed?: boolean; suspended?: boolean }>([
  { name: "Playful reactions turn off", allowed: false },
  { name: "Step aside or the screen lock holds her", suspended: true },
])("$name during a push ends it", async ({ allowed, suspended }) => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  await h.advance(500);

  if (allowed === false) h.setAllowed(false);
  if (suspended) h.setSuspended(true);
  await h.advance(STEP_MS);
  await h.flush();

  expect(h.isHeld()).toBe(false);
  expect(h.releasedFaces).toEqual(["angry"]);
  expect(h.hitTestMoves.at(-1)).toBe(false);
  // The clip stops and the window stays where it was; nothing is reported.
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_kick", mirror: true },
    { id: "idle", mirror: false },
  ]);
  await h.advance(8000);
  expect(h.x("settings")).toBe(1000);
  expect(h.written("settings")).toEqual([]);
  expect(h.done).toEqual([]);
});

it("sets lastPush on an idle push that moved a window and leaves it null after a Settings kick", async () => {
  const threads = harness({
    targets: [{ label: "threads", listed: { x: 900, y: 300, width: 500, height: 680 } }],
  });
  expect(threads.push.lastPush()).toBeNull();
  expect(await threads.push.pushNearby("push")).toBe(true);
  await threads.flush();
  await threads.advance(8100);

  expect(threads.done).toHaveLength(1);
  expect(threads.doneClocks).toHaveLength(1);
  expect(threads.push.lastPush()).toEqual({
    window: "Threads",
    action: "push",
    since: threads.doneClocks[0],
  });

  const kick = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await kick.push.kickSettings("settings")).toBe(true);
  await kick.flush();
  await kick.advance(7100);
  expect(kick.done).toHaveLength(1);
  expect(kick.push.lastPush()).toBeNull();

  // A push that the user stopped at contact moved nothing and sets nothing.
  const stopped = harness({
    targets: [{ label: "threads", listed: { x: 900, y: 300, width: 500, height: 680 } }],
  });
  expect(await stopped.push.pushNearby("push")).toBe(true);
  await stopped.flush();
  await stopped.advance(3600);
  stopped.setCursor(1100, 400);
  stopped.setButton(true);
  await stopped.advance(5000);
  expect(stopped.done).toEqual([]);
  expect(stopped.push.lastPush()).toBeNull();
});

it("a screen lock or Step aside ends the run without a tick, leaving her visible and released", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: FAR_SETTINGS }],
    monitors: [MONITOR, RIGHT_MONITOR],
  });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  await h.advance(500);
  expect(h.events).toEqual(["vanish", "appear"]);

  // The frame loop stops at once on a lock; no tick will come again.
  h.setSuspended(true);
  h.tick(STEP_MS);
  await h.flush();

  expect(h.isHeld()).toBe(false);
  expect(h.releasedFaces).toEqual(["angry"]);
  expect(h.hitTestMoves.at(-1)).toBe(false);
  expect(h.events).toEqual(["vanish", "appear"]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([2414, 680]);
  expect(h.drops).toEqual([]);
  expect(h.isHidden()).toBe(false);
  expect(h.played).toEqual([
    { id: "window_kick", mirror: true },
    { id: "idle", mirror: false },
  ]);
  expect(h.done).toEqual([]);
});

it("ends the run and cancels the walker when her walk clip is lost to another motion", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  h.deferWalk();
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  expect(h.walkedTo).toEqual([714]);
  expect(h.hitTestMoves).toEqual([true]);

  // Another motion takes the body while she walks: the walk is lost and the run ends.
  h.takeOver("happy");
  await h.flush();

  expect(h.walkCancels()).toBe(1);
  expect(h.isHeld()).toBe(false);
  expect(h.hitTestMoves).toEqual([true, false]);
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "happy", mirror: false },
  ]);
  expect(h.faces).toEqual([]);
  expect(h.marks).toEqual([]);
  await h.advance(8000);
  expect(h.done).toEqual([]);
  expect(h.x("settings")).toBe(1000);
});

it.each<"peek" | "abortTravel">([
  "peek",
  "abortTravel",
])("a throw from %s answers the start false and lets the push run again", async (reject) => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    peekActive: true,
    reject,
  });

  const first = h.push.kickSettings("settings");
  let answered: boolean | undefined;
  void first.then((value) => {
    answered = value;
  });
  await h.flush();

  expect(answered).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([]);

  // The failed run let the push go: a later one starts.
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  expect(h.played).toEqual([{ id: "window_kick", mirror: true }]);
});

it.each<{
  name: string;
  target: ScreenRect;
  monitors?: ScreenMonitor[];
  seat?: "window" | "armchair";
  peek?: boolean;
  timeline: string[];
  endPet: [number, number];
  endX: number;
}>([
  {
    name: "a window seat by a window she cannot walk to",
    target: FAR_SETTINGS,
    monitors: [MONITOR, RIGHT_MONITOR],
    seat: "window",
    timeline: ["hold", "vanish", "abort-travel", "release", "drop", "move 2414,680", "appear"],
    endPet: [2414, 680],
    endX: 3120,
  },
  {
    name: "a window seat by a window she could walk to",
    target: SETTINGS_FRAME,
    seat: "window",
    timeline: ["hold", "vanish", "abort-travel", "release", "drop", "move 714,680", "appear"],
    endPet: [714, 680],
    endX: 1420,
  },
  {
    name: "an armchair by a window she cannot walk to",
    target: FAR_SETTINGS,
    monitors: [MONITOR, RIGHT_MONITOR],
    seat: "armchair",
    timeline: ["hold", "vanish", "abort-travel", "release", "drop", "move 2414,680", "appear"],
    endPet: [2414, 680],
    endX: 3120,
  },
  {
    name: "a peek by a window she could walk to",
    target: SETTINGS_FRAME,
    peek: true,
    timeline: [
      "hold",
      "vanish",
      "abort-travel",
      "release",
      "peek-exit",
      "drop",
      "move 714,680",
      "appear",
    ],
    endPet: [714, 680],
    endX: 1420,
  },
])("vanishes first for $name, then lets her go, places her on the floor and travels", async ({
  target,
  monitors,
  seat,
  peek,
  timeline,
  endPet,
  endX,
}) => {
  const h = harness({
    targets: [{ label: "settings", listed: target }],
    ...(monitors ? { monitors } : {}),
    ...(seat ? { seat } : {}),
    ...(peek ? { peekActive: true } : {}),
    pet: { x: 500, y: 480, width: 300, height: 400 },
  });
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  await h.flush();

  expect(h.timeline).toEqual(timeline);
  expect(h.walkedTo).toEqual([]);
  expect(h.drops).toEqual([{ place: true }]);

  await h.advance(7000);
  expect(h.timeline).toEqual([...timeline, "hold-off"]);
  expect(h.x("settings")).toBe(endX);
  expect([h.petFrame.x, h.petFrame.y]).toEqual(endPet);
  expect(h.drops).toEqual([{ place: true }]);
  expect(h.events).toEqual(["vanish", "appear"]);
  expect(h.played.map((p) => p.id)).toEqual(["window_kick", "idle"]);
  expect(h.isSeated()).toBe(false);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toHaveLength(1);
});

it("an abort in the middle of the vanish leaves her visible on the floor", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    pet: { x: 500, y: 480, width: 300, height: 400 },
  });
  h.deferVanish();
  const started = h.push.kickSettings("settings");
  let answered: boolean | undefined;
  void started.then((value) => {
    answered = value;
  });
  await h.flush();
  expect(h.isHidden()).toBe(true);

  // A suspension ends the run while she is vanished and before the floor placement.
  h.setSuspended(true);
  await h.flush();
  h.releaseVanish();
  await h.flush();

  expect(answered).toBe(false);
  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "appear",
    "hold-off",
  ]);
  expect(h.isHidden()).toBe(false);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([500, 680]);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([]);
});

it("an agent move during the vanish of a seated start releases nothing and shows her", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    pet: { x: 500, y: 480, width: 300, height: 400 },
  });
  h.deferVanish();
  const started = h.push.kickSettings("settings");
  await h.flush();
  expect(h.isHidden()).toBe(true);

  h.abort("agent");
  h.releaseVanish();
  await h.flush();

  expect(await started).toBe(false);
  expect(h.timeline).toEqual(["hold", "vanish", "appear", "hold-off"]);
  expect(h.events).toEqual(["vanish", "appear"]);
  expect(h.isHidden()).toBe(false);
});

it("a start while suspended neither vanishes nor releases her seat", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    pet: { x: 500, y: 480, width: 300, height: 400 },
    suspended: true,
  });

  expect(await h.push.kickSettings("settings")).toBe(false);
  await h.flush();

  expect(h.timeline).toEqual(["hold", "hold-off"]);
  expect(h.events).toEqual([]);
  expect(h.isHidden()).toBe(false);
  expect(h.isSeated()).toBe(true);
});

it("stays beside a window on another monitor after a standing-start vanish", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: FAR_SETTINGS }],
    monitors: [MONITOR, RIGHT_MONITOR],
  });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  await h.advance(7000);

  expect(h.walkedTo).toEqual([]);
  expect(h.timeline).toEqual([
    "hold",
    "abort-travel",
    "release",
    "vanish",
    "move 2414,680",
    "appear",
    "hold-off",
  ]);
  expect(h.events).toEqual(["vanish", "appear"]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([2414, 680]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.x("settings")).toBe(3120);
  expect(h.done).toHaveLength(1);
});

it("vanishes first when she is strolling along a window top, and lands on the floor when no place is found", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    stroll: true,
    pet: { x: 500, y: 480, width: 300, height: 400 },
  });
  h.deferVanish();
  const started = h.push.kickSettings("settings");
  await h.flush();
  expect(h.isHidden()).toBe(true);
  expect(h.isSeated()).toBe(false);

  // The second look finds no place.
  h.unlist("settings");
  h.releaseVanish();
  expect(await started).toBe(false);
  await h.flush();

  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "drop",
    "appear",
    "hold-off",
  ]);
  expect(h.events).toEqual(["vanish", "appear"]);
  expect(h.drops).toEqual([{ place: true }, { place: true }]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([500, 680]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([]);
});

it.each<{
  name: string;
  start: { seat?: "window" | "armchair"; peekActive?: boolean; stroll?: boolean };
}>([
  { name: "a window seat", start: { seat: "window" } },
  { name: "a stroll on a window top", start: { stroll: true } },
])("is standing when she appears again after a start from $name", async ({ start }) => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    pet: { x: 500, y: 480, width: 300, height: 400 },
    ...start,
  });
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  await h.flush();
  await h.advance(7000);

  expect(h.events).toEqual(["vanish", "appear"]);
  expect(h.appearStanding()).toEqual([true]);
  expect(h.done).toHaveLength(1);
});

it("does not appear before the pose cut is done", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    pet: { x: 500, y: 480, width: 300, height: 400 },
    deferCut: true,
  });
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  await h.flush();

  expect(h.timeline).toEqual(["hold", "vanish", "abort-travel", "release", "drop", "move 714,680"]);
  expect(h.events).toEqual(["vanish"]);
  expect(h.isHidden()).toBe(true);

  h.releaseCut();
  await h.flush();

  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "move 714,680",
    "appear",
  ]);
  expect(h.events).toEqual(["vanish", "appear"]);
  expect(h.isHidden()).toBe(false);
  expect(h.appearStanding()).toEqual([true]);
  await h.advance(7000);
  expect(h.done).toHaveLength(1);
});

it("a run aborted while the cut is pending in go shows her in the cleanup, not through go", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    pet: { x: 500, y: 480, width: 300, height: 400 },
    deferCut: true,
  });
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  await h.flush();

  // The cut is pending, so she is still hidden; a suspension ends the run.
  h.setSuspended(true);
  await h.flush();
  expect(h.events).toEqual(["vanish"]);
  expect(h.isHidden()).toBe(true);

  h.releaseCut();
  await h.flush();

  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "move 714,680",
    "drop",
    "appear",
    "hold-off",
  ]);
  expect(h.events).toEqual(["vanish", "appear"]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([]);
});

it("a pose cut that rejects in the cleanup still ends with her visible", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    pet: { x: 500, y: 480, width: 300, height: 400 },
    deferCut: true,
    rejectCut: true,
  });
  h.deferVanish();
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.setSuspended(true);
  await h.flush();
  h.releaseVanish();
  await h.flush();

  // The cleanup is waiting on the cut before showing her.
  expect(h.events).toEqual(["vanish"]);
  expect(h.isHidden()).toBe(true);

  h.releaseCut();
  await h.flush();

  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "appear",
    "hold-off",
  ]);
  expect(h.events).toEqual(["vanish", "appear"]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([]);
  expect(await started).toBe(false);
});

it("ends on the floor, visible and free, when the hold suspends during the kick", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    pet: { x: 50, y: 350, width: 300, height: 400 },
  });
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  await h.flush();

  await h.advance(500);

  h.setSuspended(true);
  await h.flush();

  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "move 714,680",
    "appear",
    "hold-off",
  ]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([714, 680]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.isSeated()).toBe(false);
  expect(h.x("settings")).toBe(1000);
  expect(h.done).toEqual([]);
});

it("gives up with off_place when the target moves away while she walks to it", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  h.deferWalk();
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  expect(h.walkedTo).toEqual([714]);

  // Settings moves while she walks to it.
  h.target("settings").listed.x = 1200;
  h.target("settings").outer.x = 1200;
  h.releaseWalk();
  await h.flush();

  // No clip and no slide; the run ends off_place and reports nothing.
  expect([h.petFrame.x, h.petFrame.y]).toEqual([714, 680]);
  expect(h.played.map((p) => p.id)).toEqual(["walk", "idle"]);
  expect(h.written("settings")).toEqual([]);
  expect(h.x("settings")).toBe(1200);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([]);
});

it("a target that closes before contact ends the run at once without kicking the air", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  await h.advance(1100);

  // Settings closes before the contact frame (1.2 s).
  h.target("settings").gone = true;
  await h.advance(200);
  await h.flush();

  // The run ended at contact, not at the end of the clip.
  expect(h.isHeld()).toBe(false);
  expect(h.releasedFaces).toEqual(["angry"]);
  expect(h.hitTestMoves.at(-1)).toBe(false);
  expect(h.x("settings")).toBe(1000);
  expect(h.written("settings")).toEqual([]);
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_kick", mirror: true },
    { id: "idle", mirror: false },
  ]);
  await h.advance(6000);
  expect(h.done).toEqual([]);
});

it("refuses a start while a run is active and lets the active run finish", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  // Another run cannot start while this one is in flight.
  expect(await h.push.kickSettings("settings")).toBe(false);
  expect(await h.push.pushNearby("push")).toBe(false);

  await h.advance(2000);
  expect(h.x("settings")).toBe(1420);
  await h.advance(5200);
  expect(h.done).toHaveLength(1);
});

it("dispose in the middle of a run ends it released and reports nothing", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  await h.advance(500);

  h.push.dispose();
  await h.flush();

  expect(h.isHeld()).toBe(false);
  expect(h.releasedFaces).toEqual(["angry"]);
  expect(h.hitTestMoves.at(-1)).toBe(false);
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_kick", mirror: true },
    { id: "idle", mirror: false },
  ]);
  await h.advance(8000);
  expect(h.x("settings")).toBe(1000);
  expect(h.done).toEqual([]);
  expect(await h.push.kickSettings("settings")).toBe(false);
});

it("a kick that fails after the claim answers false only once she is let go and visible", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    pet: { x: 500, y: 480, width: 300, height: 400 },
  });
  let answered: {
    value: boolean;
    held: boolean;
    hidden: boolean;
    last: string | undefined;
  } | null = null;
  const started = h.push.kickSettings("settings");
  void started.then((value) => {
    answered = {
      value,
      held: h.isHeld(),
      hidden: h.isHidden(),
      last: h.timeline.at(-1),
    };
  });
  await h.flush();

  // She vanished for the seat and is held; the second look now finds no room.
  expect(h.timeline).toEqual(["hold", "vanish", "abort-travel", "release"]);
  h.unlist("settings");
  h.tick(STEP_MS);
  await h.flush();

  expect(answered).toEqual({ value: false, held: false, hidden: false, last: "hold-off" });
  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "drop",
    "appear",
    "hold-off",
  ]);
  expect(h.isHidden()).toBe(false);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([500, 680]);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([]);
});

it("leaves out a fixed foreign window and plans for the next, and moves nothing when none is movable", async () => {
  const h = harness({
    foreign: [
      {
        ownerName: "Google Chrome",
        listed: { x: 700, y: 300, width: 500, height: 680 },
        check: "fixed",
      },
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
  });
  expect(await h.push.pushNearby("push")).toBe(true);
  await h.flush();
  await h.advance(3600);
  await h.advance(50);
  await h.advance(700);

  expect(h.foreign(0).outer.x).toBe(700);
  expect(h.foreign(1).outer.x).toBe(1500);

  const none = harness({
    foreign: [
      {
        ownerName: "Google Chrome",
        listed: { x: 700, y: 300, width: 500, height: 680 },
        check: "fixed",
      },
    ],
  });
  expect(await none.push.pushNearby("push")).toBe(false);
  await none.flush();
  expect(none.foreign(0).outer.x).toBe(700);
  expect(none.played).toEqual([]);
});

it("skips a foreign window that is excluded, has no app name or is in use, and pushes the next", async () => {
  const h = harness({
    otherApps: { excluded: ["Slack"] },
    foreign: [
      { ownerName: null, listed: { x: 500, y: 300, width: 300, height: 680 }, check: "movable" },
      { ownerName: "Slack", listed: { x: 700, y: 300, width: 300, height: 680 }, check: "movable" },
      { ownerName: "Safari", listed: { x: 750, y: 300, width: 400, height: 680 }, check: "in_use" },
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
  });
  expect(await h.push.pushNearby("push")).toBe(true);
  await h.flush();
  await h.advance(3700);
  await h.advance(700);

  expect(h.foreign(0).outer.x).toBe(500);
  expect(h.foreign(1).outer.x).toBe(700);
  expect(h.foreign(2).outer.x).toBe(750);
  expect(h.foreign(3).outer.x).toBe(1500);
});

it("leaves a foreign window in place when it is in use at the contact, and the clip plays on", async () => {
  const h = harness({
    foreign: [
      {
        ownerName: "Google Chrome",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
  });
  expect(await h.push.pushNearby("push")).toBe(true);
  await h.flush();

  // Before the push's contact frame the user takes the window.
  await h.advance(1100);
  h.foreign(0).check = "in_use";
  await h.advance(900);
  expect(h.foreign(0).writes).toEqual([]);

  await h.advance(2000);
  expect(h.foreign(0).outer.x).toBe(1200);
  expect(h.foreign(0).writes).toEqual([]);

  // The clip plays to its end; nothing is reported for a window that stayed.
  await h.advance(5000);
  expect(h.played.filter((p) => p.id === "window_push_out")).toHaveLength(1);
  expect(h.done).toEqual([]);
});

it("plays the clip and leaves the foreign window when its app is excluded after the look before the contact", async () => {
  const h = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
  });
  expect(await h.push.pushNearby("push")).toBe(true);
  await h.flush();

  // The look after the walk chose Notes; the app is excluded during the clip, before the contact.
  await h.advance(1100);
  h.setExcludedApps(["Notes"]);
  await h.advance(9000);

  expect(h.foreign(0).writes).toEqual([]);
  expect(h.foreign(0).outer.x).toBe(1200);
  expect(h.played.filter((p) => p.id === "window_push_out")).toHaveLength(1);
  expect(h.done).toEqual([]);
});

it("does not stop a slide whose window lags several steps behind, and stops one moved back", async () => {
  const lagging = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
        lag: 3,
      },
    ],
  });
  expect(await lagging.push.pushNearby("push")).toBe(true);
  await lagging.flush();
  await lagging.advance(5000);

  // The slide ran to its end even though the frame read lagged behind the writes.
  expect(lagging.foreign(0).writes.at(-1)?.[0]).toBe(1500);
  expect(lagging.foreign(0).writes.length).toBeGreaterThan(20);

  const back = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
  });
  expect(await back.push.pushNearby("push")).toBe(true);
  await back.flush();
  // 3700 ms puts the slide 70 ms in, past its first writes.
  await back.advance(3700);
  await back.advance(70);
  const written = back.foreign(0).writes.length;
  const at = back.foreign(0).outer.x;
  expect(written).toBeGreaterThan(0);
  expect(at).toBeLessThan(1500);

  // Someone moves the window back: the next read is below the last read and stops the writes.
  back.foreign(0).outer.x = at - 40;
  await back.advance(800);
  expect(back.foreign(0).writes.length).toBe(written);
  expect(back.foreign(0).outer.x).toBe(at - 40);
});

it("keeps a busy foreign window in place, resumes once it is free, and ends the slide on a refusal", async () => {
  const skipped = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
        busy: true,
      },
    ],
  });
  expect(await skipped.push.pushNearby("push")).toBe(true);
  await skipped.flush();
  await skipped.advance(9000);

  expect(skipped.foreign(0).outer.x).toBe(1200);
  expect(skipped.played.filter((p) => p.id === "window_push_out")).toHaveLength(1);
  expect(skipped.done).toEqual([]);
  expect(skipped.push.lastPush()).toBeNull();

  const busyThenWrites = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
        busy: 3,
      },
    ],
  });
  expect(await busyThenWrites.push.pushNearby("push")).toBe(true);
  await busyThenWrites.flush();
  await busyThenWrites.advance(5000);
  expect(busyThenWrites.foreign(0).outer.x).toBe(1500);

  const refused = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
  });
  expect(await refused.push.pushNearby("push")).toBe(true);
  await refused.flush();
  await refused.advance(3700);
  await refused.advance(70);
  const written = refused.foreign(0).writes.length;
  const at = refused.foreign(0).outer.x;
  expect(written).toBeGreaterThan(0);

  // The app refuses the next move: the slide ends there.
  refused.foreign(0).refuse = true;
  await refused.advance(800);
  expect(refused.foreign(0).writes.length).toBe(written);
  expect(refused.foreign(0).outer.x).toBe(at);
});

it("keeps sliding and reports the push when busy answers' moves land one step later", async () => {
  const h = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
        busy: true,
        lag: 1,
      },
    ],
  });
  expect(await h.push.pushNearby("push")).toBe(true);
  await h.flush();
  await h.advance(9000);

  expect(h.foreign(0).outer.x).toBeCloseTo(1500, 1);
  expect(h.done).toHaveLength(1);
  expect(h.push.lastPush()).toEqual({ window: "Notes", action: "push", since: expect.any(Number) });
});

it("leaves no lastPush when a foreign app swallows the moves", async () => {
  const h = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
        swallow: true,
      },
    ],
  });
  expect(await h.push.pushNearby("push")).toBe(true);
  await h.flush();
  await h.advance(9000);

  expect(h.foreign(0).outer.x).toBe(1200);
  expect(h.played.filter((p) => p.id === "window_push_out")).toHaveLength(1);
  expect(h.done).toEqual([]);
  expect(h.push.lastPush()).toBeNull();
});

it("leaves no lastPush when an app swallowed the moves and the user then drags its window", async () => {
  const h = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
        swallow: true,
      },
    ],
  });
  expect(await h.push.pushNearby("push")).toBe(true);
  await h.flush();
  await h.advance(3700);
  await h.advance(70);
  expect(h.foreign(0).outer.x).toBe(1200);
  const written = h.foreign(0).writes.length;
  expect(written).toBeGreaterThan(0);

  // The app swallowed her writes; the user then drags the window during the slide.
  h.foreign(0).outer.x = 1600;
  await h.advance(800);
  expect(h.foreign(0).writes.length).toBe(written);
  expect(h.foreign(0).outer.x).toBe(1600);

  await h.advance(5000);
  expect(h.done).toEqual([]);
  expect(h.push.lastPush()).toBeNull();
});

it.each([
  "walk",
  "slide",
] as const)("ends the run when the foreign target closes during the %s", async (when) => {
  const h = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
      {
        ownerName: "Safari",
        listed: { x: 1200, y: 300, width: 400, height: 680 },
        check: "movable",
      },
    ],
  });
  if (when === "walk") {
    h.deferWalk();
    expect(await h.push.pushNearby("push")).toBe(true);
    await h.flush();

    // The window closes while she walks to it; the look after the walk finds no target.
    h.foreign(0).gone = true;
    h.releaseWalk();
    await h.flush();
    await h.advance(9000);

    expect(h.played.map((p) => p.id)).toEqual(["walk", "idle"]);
    expect(h.foreign(0).writes).toEqual([]);
    expect(h.foreign(1).writes).toEqual([]);
    expect(h.done).toEqual([]);
    expect(h.isHeld()).toBe(false);
  } else {
    expect(await h.push.pushNearby("push")).toBe(true);
    await h.flush();
    await h.advance(3700);
    await h.advance(70);
    const written = h.foreign(0).writes.length;
    const at = h.foreign(0).outer.x;
    expect(written).toBeGreaterThan(0);

    // The window closes during the slide: the read fails and the slide stops there.
    h.foreign(0).gone = true;
    await h.advance(800);
    expect(h.foreign(0).writes.length).toBe(written);
    expect(h.foreign(0).outer.x).toBe(at);
    await h.advance(5000);
    expect(h.done).toEqual([
      {
        windowLabel: "other_app",
        clip: "push",
        cause: "idle",
        reacted: { motion: "window_push_out" },
      },
    ]);
    expect(h.push.lastPush()).toEqual({
      window: "Notes",
      action: "push",
      since: expect.any(Number),
    });
  }
});
