import { expect, it } from "vitest";
import { renderClientContext } from "../../../dispatcher/backend/client-context-text";
import { buildContext } from "../../../dispatcher/backend/context-builder";
import { createStateReader } from "../../../dispatcher/backend/state-snapshot";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { OsEventPayload } from "../../../io/window/tauri-listen";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import {
  createPushScene,
  type ForeignTargetSpec,
  type PushSceneOpts,
  SETTINGS_FRAME,
  type TargetSpec,
  THREADS_FRAME,
} from "../ambient/window-push/test-helpers";
import type { WindowPushLast } from "../ambient/window-push/window-push";
import { wireWindowPush } from "./wire-window-push";

const MIN = 60_000;

function harness(
  opts: {
    targets?: TargetSpec[];
    foreign?: ForeignTargetSpec[];
    otherApps?: PushSceneOpts["otherApps"];
    boundId?: string | null;
    cursor?: boolean;
  } = {},
) {
  const scene = createPushScene({
    targets: opts.targets,
    foreign: opts.foreign,
    otherApps: opts.otherApps,
  });
  const pushes: BusEnvelope[] = [];
  let tickHandler: ((e: { payload: OsEventPayload }) => void) | undefined;
  const wiring = wireWindowPush({
    boundId: opts.boundId ?? null,
    bus: {
      push: (env) => {
        pushes.push(env);
        return true;
      },
    },
    gate: { ...scene.gate, canKickWindow: () => true, markWindowKick: () => {} },
    renderer: scene.renderer,
    locomotion: { ...scene.locomotion, frame: scene.frame, walker: scene.walker },
    peek: scene.peek,
    availability: {
      isFree: () => true,
      isConversationFree: () => true,
      canClaimBody: () => true,
      canStartMotion: () => true,
    },
    hold: scene.hold,
    footprint: scene.footprint,
    hitTest: scene.hitTest,
    walk: scene.walk,
    mood: () => null,
    config: () => ({ window_push_wait_min: [20, 40], window_push_idle_ms: 10_000 }),
    reducedMotion: () => false,
    random: () => 0,
    now: scene.now,
    listWindows: scene.listWindows,
    windowByLabel: scene.windowByLabel,
    primaryButtonDown: scene.primaryButtonDown,
    otherAppsEnabled: () => scene.otherApps.enabled(),
    excludedApps: { includes: (app: string) => scene.otherApps.excluded(app) },
    windowMovePermission: scene.otherApps.permission,
    foreignWindowCheck: scene.otherApps.check,
    moveForeignWindow: scene.otherApps.move,
    windowBounds: scene.otherApps.bounds,
    ...(opts.cursor === false ? {} : { cursor: scene.cursor }),
    listen: async (_event, handler) => {
      tickHandler = handler;
      return () => {};
    },
  });
  const emitIdle = (idleMs: number): void => {
    tickHandler?.({
      payload: { event_name: "os_idle_tick", ts: scene.now(), data: { os_idle_ms: idleMs } },
    });
  };
  return {
    wiring,
    pushes,
    played: scene.played,
    faces: scene.faces,
    byLabelCalls: scene.byLabelCalls,
    preloaded: scene.preloaded,
    advance: scene.advance,
    flush: scene.flush,
    emitIdle,
    setNow: scene.setNow,
    target: scene.target,
    foreign: scene.foreign,
    permissionCalls: scene.permissionCalls,
    setOtherAppsEnabled: scene.setOtherAppsEnabled,
    setExcludedApps: scene.setExcludedApps,
    deferWalk: scene.deferWalk,
    releaseWalk: scene.releaseWalk,
    now: scene.now,
    lastPush: () => wiring.lastPush(),
  };
}

const OFF_NOTICING: NoticingSettings = {
  enabled: false,
  paused: false,
  sendConversation: false,
  provider: "google",
  address: { google: "", alibaba: "" },
  accepted: { google: false, alibaba: false },
};

/** The rendered body line of a next turn's observation block, with Noticing off. */
async function bodyLine(lastPush: () => WindowPushLast | null, nowMs: number): Promise<string> {
  const reader = createStateReader({
    now: () => nowMs,
    timezone: () => "UTC",
    body: () => ({ posture: { state: "standing" }, since: nowMs }),
    place: () => "desktop",
    holding: () => null,
    mouth: () => null,
    away: () => null,
    doze: () => null,
    windowPush: lastPush,
    output: () => ({ voice: "on", bubble: "always" }),
    frontmost: () => undefined,
    rest: () => null,
    mood: () => null,
    relations: () => [],
    together: () => null,
    lastTogether: () => null,
    presets: () => [],
    openIds: () => [],
    selfId: () => "default",
    vrm: () => null,
    position: async () => null,
    moving: () => false,
    startedAt: async () => nowMs,
    screenRecording: async () => "granted",
    noticing: () => OFF_NOTICING,
    decisionHealth: () => ({ kind: "ok" }),
  });
  const env: BusEnvelope = {
    seq_id: 1,
    source: "timer_scheduler",
    event_name: "time_milestone.first_activity",
    ts: nowMs,
    payload: { name: "first_activity", local_time: "12:00" },
  };
  const built = await buildContext(env, { reader });
  return renderClientContext(built.clientContext, nowMs)
    .split("\n")
    .find((line) => line.startsWith("body:"))!;
}

it("wires without a cursor dep outside Tauri", () => {
  const h = harness({ targets: [], cursor: false });

  expect(h.wiring.lastPush()).toBeNull();
  h.wiring.dispose();
});

it("sends one proactive.window_kicked with what played after an angry Settings kick, and none for an idle push", async () => {
  const kick = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  await kick.wiring.onSettingsOpenedAngry();
  await kick.flush();

  expect(kick.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_kick", mirror: true },
  ]);
  await kick.advance(6900);
  expect(kick.pushes).toEqual([]);
  await kick.advance(100);
  expect(kick.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.window_kicked",
      ts: expect.any(Number),
      payload: { reacted: { face: "angry", motion: "window_kick" } },
    },
  ]);
  expect(kick.faces).toEqual(["angry"]);
  expect(kick.target("settings")!.writes.length).toBeGreaterThan(0);

  const idle = harness({ targets: [{ label: "threads", listed: THREADS_FRAME }] });
  idle.setNow(1_000_000 + 20 * MIN);
  idle.emitIdle(10_000);
  await idle.flush();
  await idle.advance(9000);

  expect(idle.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_push_in", mirror: true },
    { id: "window_push_out", mirror: true },
    { id: "idle", mirror: false },
  ]);
  expect(idle.target("threads")!.writes.length).toBeGreaterThan(0);
  expect(idle.pushes).toEqual([]);
});

it("keeps the proactive.window_kicked event when Settings closes during the slide", async () => {
  const kick = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  await kick.wiring.onSettingsOpenedAngry();
  await kick.flush();

  // The kick's contact is at 1.2 s; 300 ms into the slide the window closes.
  await kick.advance(1500);
  kick.target("settings").gone = true;
  await kick.advance(6000);

  expect(kick.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.window_kicked",
      ts: expect.any(Number),
      payload: { reacted: { face: "angry", motion: "window_kick" } },
    },
  ]);
});

it("a bound pet never targets or moves the main window's Settings or Threads", async () => {
  const targets = [
    { label: "settings", listed: SETTINGS_FRAME },
    { label: "threads", listed: THREADS_FRAME },
    { label: "settings-mio", listed: { x: 300, y: 300, width: 400, height: 680 } },
  ];
  const idle = harness({ boundId: "mio", targets });
  idle.setNow(1_000_000 + 20 * MIN);
  idle.emitIdle(10_000);
  await idle.flush();
  await idle.advance(9000);

  expect(idle.byLabelCalls.length).toBeGreaterThan(0);
  expect(idle.byLabelCalls.every((label) => label === "settings-mio")).toBe(true);
  expect(idle.target("settings")!.writes).toEqual([]);
  expect(idle.target("threads")!.writes).toEqual([]);
  expect(idle.target("settings-mio")!.writes.length).toBeGreaterThan(0);

  const kick = harness({ boundId: "mio", targets });
  await kick.wiring.onSettingsOpenedAngry();
  await kick.flush();
  await kick.advance(7000);

  expect(kick.byLabelCalls.length).toBeGreaterThan(0);
  expect(kick.byLabelCalls.every((label) => label === "settings-mio")).toBe(true);
  expect(kick.target("settings")!.writes).toEqual([]);
  expect(kick.target("threads")!.writes).toEqual([]);
  expect(kick.target("settings-mio")!.writes.length).toBeGreaterThan(0);
});

it("pushes a foreign app's window at idle when the switch is on and permission is granted", async () => {
  const h = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
  });
  h.setNow(1_000_000 + 20 * MIN);
  h.emitIdle(10_000);
  await h.flush();
  await h.advance(9000);

  expect(h.foreign(0).outer.x).toBe(1500);
  expect(h.lastPush()).toEqual({ window: "Notes", action: "push", since: expect.any(Number) });
});

it("leaves foreign windows alone when the switch is off, and still pushes its own window", async () => {
  const h = harness({
    otherApps: { enabled: false },
    targets: [{ label: "threads", listed: THREADS_FRAME }],
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 800, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
  });
  h.setNow(1_000_000 + 20 * MIN);
  h.emitIdle(10_000);
  await h.flush();
  await h.advance(9000);

  expect(h.foreign(0).outer.x).toBe(800);
  expect(h.target("threads").outer.x).toBe(1200);
  expect(h.permissionCalls()).toBe(0);
});

it("reads the move permission once per idle push and pushes nothing when it is denied", async () => {
  const denied = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
    otherApps: { permission: "denied" },
  });
  denied.setNow(1_000_000 + 20 * MIN);
  denied.emitIdle(10_000);
  await denied.flush();
  await denied.advance(9000);

  expect(denied.foreign(0).outer.x).toBe(1200);
  expect(denied.played).toEqual([]);
  expect(denied.permissionCalls()).toBe(1);

  // Read once at the start: a second answer of denied is never asked for.
  const once = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
    otherApps: { permission: ["granted", "denied"] },
  });
  once.setNow(1_000_000 + 20 * MIN);
  once.emitIdle(10_000);
  await once.flush();
  await once.advance(9000);

  expect(once.foreign(0).outer.x).toBe(1500);
  expect(once.permissionCalls()).toBe(1);
});

it("skips a foreign window whose app is on the Excluded apps list", async () => {
  const h = harness({
    otherApps: { excluded: ["Notes"] },
    targets: [{ label: "threads", listed: THREADS_FRAME }],
    foreign: [
      { ownerName: "Notes", listed: { x: 800, y: 300, width: 500, height: 680 }, check: "movable" },
    ],
  });
  h.setNow(1_000_000 + 20 * MIN);
  h.emitIdle(10_000);
  await h.flush();
  await h.advance(9000);

  expect(h.foreign(0).outer.x).toBe(800);
  expect(h.target("threads").outer.x).toBe(1200);
});

it("drops a pushed app from the observation line once it is excluded, with Noticing off", async () => {
  const h = harness({
    foreign: [
      {
        ownerName: "Google Chrome",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
  });
  h.setNow(1_000_000 + 20 * MIN);
  h.emitIdle(10_000);
  await h.flush();
  await h.advance(9000);

  const pushed = h.lastPush();
  expect(pushed).toEqual({
    window: "Google Chrome",
    action: "push",
    since: expect.any(Number),
  });
  expect(await bodyLine(h.lastPush, pushed!.since + 12 * MIN)).toContain(
    ", pushed the Google Chrome window aside 12min ago",
  );

  h.setExcludedApps(["Google Chrome"]);
  expect(h.lastPush()).toBeNull();
  expect(await bodyLine(h.lastPush, h.now())).not.toContain("window aside");
});

it("gives a bound character no foreign target", async () => {
  const h = harness({
    boundId: "mio",
    targets: [{ label: "settings-mio", listed: { x: 300, y: 300, width: 400, height: 680 } }],
    foreign: [
      { ownerName: "Notes", listed: { x: 100, y: 300, width: 400, height: 680 }, check: "movable" },
    ],
  });
  h.setNow(1_000_000 + 20 * MIN);
  h.emitIdle(10_000);
  await h.flush();
  await h.advance(9000);

  expect(h.foreign(0).outer.x).toBe(100);
  expect(h.target("settings-mio").outer.x).toBe(0);
  expect(h.permissionCalls()).toBe(0);
});

it.each([
  "switch",
  "excluded",
] as const)("ends the run when the foreign target stops being allowed during the walk (%s)", async (how) => {
  const h = harness({
    foreign: [
      {
        ownerName: "Notes",
        listed: { x: 1200, y: 300, width: 500, height: 680 },
        check: "movable",
      },
    ],
  });
  h.setNow(1_000_000 + 20 * MIN);
  h.deferWalk();
  h.emitIdle(10_000);
  await h.flush();
  expect(h.played.map((p) => p.id)).toContain("walk");

  // She walks to the window; then the switch goes off or the app is excluded.
  if (how === "switch") h.setOtherAppsEnabled(false);
  else h.setExcludedApps(["Notes"]);
  h.releaseWalk();
  await h.flush();
  await h.advance(9000);

  expect(h.played.map((p) => p.id)).toEqual(["walk", "idle"]);
  expect(h.foreign(0).writes).toEqual([]);
  expect(h.foreign(0).outer.x).toBe(1200);
});
