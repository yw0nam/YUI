/**
 * state-snapshot.test.ts — one fixture feeds core() to Push (renderClientContext) and read() to Pull:
 * both state the same facts, and read() adds the async facts only it reads.
 */

const previousTz = process.env.TZ;
process.env.TZ = "Asia/Seoul";

import { afterAll, describe, expect, it } from "vitest";
import { createMoodStore } from "../../settings/mood/mood-store";
import type { DecisionHealth } from "../../settings/noticing/decision-health-settings";
import type { NoticingSettings } from "../../settings/noticing/noticing-settings";
import type { BusEnvelope } from "../core/event-bus";
import { renderClientContext } from "./client-context-text";
import { buildContext } from "./context-builder";
import { createStateReader, type StateReaderPorts } from "./state-snapshot";

afterAll(() => {
  process.env.TZ = previousTz;
});

const NOW = Date.parse("2026-12-19T12:00:00+09:00");
const BODY_SINCE = NOW - 5 * 60_000;
const FRONTMOST_SINCE = NOW - 3 * 60_000;
const REST_START = NOW - 10 * 60_000;
const REST_END = NOW + 50 * 60_000;
const MOOD_AT = NOW - 30 * 60_000;
const REL_AT = NOW - 120 * 60_000;
const LAST_TOGETHER = Date.parse("2026-12-18T22:00:00+09:00");
const STARTED_AT = Date.parse("2026-12-19T09:00:00+09:00");

const ENV: BusEnvelope = {
  seq_id: 1,
  source: "timer_scheduler",
  event_name: "time_milestone.first_activity",
  ts: NOW,
  payload: { name: "first_activity", local_time: "12:00", last_together: LAST_TOGETHER },
};

const OFF_NOTICING: NoticingSettings = {
  enabled: false,
  paused: false,
  sendConversation: false,
  sendWindowImage: false,
  provider: "google",
  address: { google: "", alibaba: "" },
  accepted: { google: false, alibaba: false },
};

const OK_HEALTH: DecisionHealth = { kind: "ok" };

function fixture(over: Partial<StateReaderPorts> = {}) {
  let saved: unknown = null;
  const moodStore = createMoodStore({
    storage: {
      load: () => saved as never,
      save: (value) => {
        saved = value;
      },
    },
  });
  moodStore.set({ emotion_id: "happy", intensity: "high", reason: "the walk" }, MOOD_AT);
  const relations = [
    { target: "user", attitude: "warm" as const, delta: 1, why: "stayed up", at: REL_AT },
  ];
  const ports: StateReaderPorts = {
    now: () => NOW,
    timezone: () => "Asia/Seoul",
    body: () => ({
      posture: {
        state: "sitting",
        perched_on: { app: "Notes", window_title: "Groceries", edge: "top" },
      },
      since: BODY_SINCE,
    }),
    place: () => "desktop",
    holding: () => "quit_pill",
    mouth: () => "taped",
    away: () => null,
    doze: () => null,
    output: () => ({ voice: "unreachable", bubble: "voice_only" }),
    frontmost: () => ({ app: "Notes", window_title: "Groceries", since: FRONTMOST_SINCE }),
    rest: () => ({ kind: "rest", choice: "hour", startedAt: REST_START, endsAt: REST_END }),
    mood: (nowMs: number) => moodStore.read(nowMs),
    relations: () => relations,
    together: () => ({ first_met_on: "2026-11-02", day: 48 }),
    lastTogether: () => LAST_TOGETHER,
    presets: () => [
      { id: "default", name: "Yui" },
      { id: "mika", name: "Mika" },
      { id: "rei", name: "Rei" },
    ],
    openIds: () => ["default", "mika"],
    selfId: () => "mika",
    vrm: () => ({ id: "carlotta", label: "Carlotta" }),
    position: async () => ({ x: 520, y: 740, monitor: 0 }),
    moving: () => true,
    startedAt: async () => STARTED_AT,
    screenRecording: async () => "granted",
    noticing: () => OFF_NOTICING,
    decisionHealth: () => OK_HEALTH,
  };
  const reader = createStateReader({ ...ports, ...over });
  return { reader, moodStore };
}

const BODY = {
  posture: {
    state: "sitting",
    perched_on: { app: "Notes", window_title: "Groceries", edge: "top" },
  },
  since: BODY_SINCE,
  for_min: 5,
  place: "desktop",
  holding: "quit_pill",
  mouth: "taped",
  away: null,
};

describe("state-snapshot — Push and Pull parity", () => {
  it("core() feeds Push with the state facts Push renders", async () => {
    const { reader } = fixture();

    const core = reader.core(NOW);

    expect(core).toEqual({
      time: "2026-12-19T12:00:00+09:00",
      timezone: "Asia/Seoul",
      body: BODY,
      output: { voice: "unreachable", bubble: "voice_only" },
      frontmost: { app: "Notes", window_title: "Groceries", since: FRONTMOST_SINCE },
      do_not_disturb: { kind: "rest", since: REST_START, ends_local: "12:50" },
      mood: { emotion_id: "happy", intensity: "medium", reason: "the walk", updated_at: MOOD_AT },
      relations: [{ target: "user", attitude: "warm", delta: 1, why: "stayed up", at: REL_AT }],
      together: { first_met_on: "2026-11-02", day: 48 },
      last_together: "2026-12-18T22:00:00+09:00",
      characters: [
        { name: "Yui", open: true, me: false },
        { name: "Mika", open: true, me: true },
        { name: "Rei", open: false, me: false },
      ],
    });

    const built = await buildContext(ENV, { reader });

    expect(renderClientContext(built.clientContext, NOW)).toBe(
      [
        "time: 2026-12-19T12:00:00+09:00 (Asia/Seoul)",
        'frontmost: Notes — "Groceries" (for 3min)',
        "do not disturb: the character is resting at the user's request (for 10min); the rest ends at 12:50 local",
        "body: sitting on the top edge of Notes, holding the Quit pill (for 5min), mouth taped; the pose holds: a cue's emotion_id plays, its motion_id is dropped",
        "output: voice unreachable, bubble voice only",
        'relation: toward user warm (last change +1, 2h ago: "stayed up")',
        'mood: happy (medium, for 30min) — "the walk"',
        "together: day 48, since 2026-11-02",
        'open characters: "Yui"',
        "trigger: milestone first_activity (fired at 12:00)",
        "last together: 2026-12-18 22:00 (14h ago)",
      ].join("\n"),
    );
  });

  it("says nothing of her replies in a Focus that leaves her voice on while it cannot speak, which the output line tells", () => {
    const rest = () => ({ kind: "focus" as const, choice: "focus_25" as const, startedAt: NOW });
    const repliesWith = (voice: "on" | "unreachable") =>
      fixture({ rest, output: () => ({ voice, bubble: "always" }) }).reader.core(NOW).do_not_disturb
        ?.replies;

    expect([repliesWith("on"), repliesWith("unreachable")]).toEqual(["spoken", undefined]);
  });

  it("tells a requested reminder's turn that its reply is spoken in a Focus that holds her voice", async () => {
    const rest = () => ({
      kind: "focus" as const,
      choice: "focus_25" as const,
      startedAt: NOW,
      voiceOff: true as const,
    });
    const repliesOn = async (event_name: string, voice: "on" | "off" = "on") => {
      const { reader } = fixture({ rest, output: () => ({ voice, bubble: "always" }) });
      const { clientContext } = await buildContext({ ...ENV, event_name }, { reader });
      return clientContext.do_not_disturb?.replies;
    };

    expect([
      await repliesOn("signals.batch"),
      await repliesOn("signals.time_sensitive"),
      await repliesOn("signals.time_sensitive", "off"),
    ]).toEqual(["written", "spoken", "written"]);
  });

  it("states that a Focus holds her voice and how many items wait, and a Rest's neither", async () => {
    const focus = fixture({
      rest: () => ({
        kind: "focus",
        choice: "focus_25",
        startedAt: NOW - 8 * 60_000,
        endsAt: NOW + 17 * 60_000,
        voiceOff: true,
      }),
      waiting: () => 3,
    });

    const built = await buildContext(ENV, { reader: focus.reader });

    expect(renderClientContext(built.clientContext, NOW)).toContain(
      "do not disturb: the character is in a focus session the user started (for 8min); it ends at 12:17 local; the character's replies are written, not spoken; 3 items wait in yui.waiting\n",
    );
    expect(fixture({ waiting: () => 3 }).reader.core(NOW).do_not_disturb).toEqual({
      kind: "rest",
      since: REST_START,
      ends_local: "12:50",
    });
  });

  it.each([
    [
      "dozing for 4 min",
      { since: NOW - 4 * 60_000, wokeAt: null },
      { for_min: 4, woke_min_ago: null },
    ],
    [
      "awake for 9 min after a doze of 4",
      { since: NOW - 13 * 60_000, wokeAt: NOW - 9 * 60_000 },
      { for_min: 4, woke_min_ago: 9 },
    ],
    [
      "awake just after a 10 s doze",
      { since: NOW - 10_000, wokeAt: NOW },
      { for_min: 1, woke_min_ago: 0 },
    ],
  ])("states in the body that she is %s", (_, doze, stated) => {
    const { reader } = fixture({ doze: () => doze });

    expect(reader.core(NOW).body.doze).toEqual(stated);
  });

  it("states a held notepad in both the snapshot body and the Push text", async () => {
    const { reader } = fixture({ holding: () => "notepad" });

    const snapshot = await reader.read();
    const built = await buildContext(ENV, { reader });

    expect(snapshot.body.holding).toBe("notepad");
    expect(renderClientContext(built.clientContext, NOW)).toContain(
      "body: sitting on the top edge of Notes, holding a notepad (for 5min), mouth taped; the pose holds: a cue's emotion_id plays, its motion_id is dropped",
    );
  });

  it("read() adds the async facts to the same core state for Pull and loopback", async () => {
    const { reader } = fixture();

    const snapshot = await reader.read();

    expect(snapshot).toEqual({
      time: "2026-12-19T12:00:00+09:00",
      timezone: "Asia/Seoul",
      body: {
        ...BODY,
        position: { x: 520, y: 740, monitor: 0 },
        moving: true,
        vrm_id: "carlotta",
        vrm_label: "Carlotta",
      },
      output: { voice: "unreachable", bubble: "voice_only" },
      frontmost: { app: "Notes", window_title: "Groceries", since: FRONTMOST_SINCE },
      do_not_disturb: { kind: "rest", since: REST_START, ends_local: "12:50" },
      mood: {
        emotion_id: "happy",
        intensity: "medium",
        reason: "the walk",
        updated_at: MOOD_AT,
        for_min: 30,
      },
      relations: [{ target: "user", attitude: "warm", delta: 1, why: "stayed up", at: REL_AT }],
      together: { first_met_on: "2026-11-02", day: 48 },
      last_together: "2026-12-18T22:00:00+09:00",
      characters: [
        { name: "Yui", open: true, me: false },
        { name: "Mika", open: true, me: true },
        { name: "Rei", open: false, me: false },
      ],
      running_since: "2026-12-19T09:00:00+09:00",
      permissions: { screen_recording: "granted" },
      decision_model: "off",
    });
  });

  it("keeps open presets in openIds order and closed presets in registry order", () => {
    const { reader } = fixture({
      presets: () => [
        { id: "a", name: "Alice" },
        { id: "b", name: "Bob" },
        { id: "c", name: "Cleo" },
      ],
      openIds: () => ["c", "a"],
      selfId: () => "b",
    });

    expect(reader.core(NOW).characters).toEqual([
      { name: "Cleo", open: true, me: false },
      { name: "Alice", open: true, me: false },
      { name: "Bob", open: false, me: true },
    ]);
  });

  it.each([
    [
      "the boot stamp",
      { startedAt: async () => Promise.reject(new Error("no boot")) },
      {
        running_since: "1970-01-01T09:00:00+09:00",
        permissions: { screen_recording: "granted" },
      },
    ],
    [
      "the screen-recording permission",
      { screenRecording: async () => Promise.reject(new Error("no permission")) },
      {
        running_since: "2026-12-19T09:00:00+09:00",
        permissions: { screen_recording: "unknown" },
      },
    ],
  ] as const)("degrades to fallbacks when %s rejects", async (_name, over, expected) => {
    const { reader } = fixture(over as Partial<StateReaderPorts>);

    const snapshot = await reader.read().catch(() => null);

    expect(snapshot?.running_since).toBe(expected.running_since);
    expect(snapshot?.permissions).toEqual(expected.permissions);
  });
});

describe("state-snapshot — window push body fact", () => {
  it("states a push 12 min ago in core and the body line, and drops it at 30 min", async () => {
    const recent = fixture({
      windowPush: () => ({ window: "Threads", action: "push", since: NOW - 12 * 60_000 }),
    });
    const exactly = fixture({
      windowPush: () => ({ window: "Threads", action: "push", since: NOW - 30 * 60_000 }),
    });
    const stale = fixture({
      windowPush: () => ({ window: "Threads", action: "push", since: NOW - 31 * 60_000 }),
    });

    expect(recent.reader.core(NOW).body.window_push).toEqual({
      window: "Threads",
      action: "push",
      ago_min: 12,
    });
    const fresh = await buildContext(ENV, { reader: recent.reader });
    expect(renderClientContext(fresh.clientContext, NOW)).toContain(
      ", pushed the Threads window aside 12min ago",
    );

    for (const old of [exactly, stale]) {
      expect(old.reader.core(NOW).body.window_push).toBeUndefined();
      const built = await buildContext(ENV, { reader: old.reader });
      expect(renderClientContext(built.clientContext, NOW)).not.toContain("window aside");
    }
  });

  it("states a foreign app's push in the body line with its name on one line", async () => {
    const { reader } = fixture({
      windowPush: () => ({ window: "Google\nChrome", action: "push", since: NOW - 12 * 60_000 }),
    });

    expect(reader.core(NOW).body.window_push).toEqual({
      window: "Google\nChrome",
      action: "push",
      ago_min: 12,
    });
    const built = await buildContext(ENV, { reader });
    expect(renderClientContext(built.clientContext, NOW)).toContain(
      ", pushed the Google Chrome window aside 12min ago",
    );
  });
});

describe("state-snapshot — decision_model", () => {
  const NOTICING: NoticingSettings = {
    enabled: true,
    paused: false,
    sendConversation: false,
    sendWindowImage: false,
    provider: "google",
    address: { google: "", alibaba: "" },
    accepted: { google: true, alibaba: false },
  };

  const CASES: ReadonlyArray<
    [
      string,
      "connected" | "off" | "refused" | "used_up" | "unreachable",
      NoticingSettings,
      DecisionHealth,
    ]
  > = [
    [
      "switch off",
      "off",
      { ...NOTICING, enabled: false, accepted: { google: true, alibaba: true } },
      { kind: "ok" },
    ],
    ["paused", "off", { ...NOTICING, paused: true }, { kind: "ok" }],
    [
      "no accepted key",
      "off",
      { ...NOTICING, accepted: { google: false, alibaba: true } },
      { kind: "ok" },
    ],
    ["health ok", "connected", NOTICING, { kind: "ok" }],
    ["refused key", "refused", NOTICING, { kind: "refused" }],
    [
      "used-up quota",
      "used_up",
      NOTICING,
      { kind: "used_up", resetsAt: "2026-12-24T00:00:00-08:00" },
    ],
    ["unreachable", "unreachable", NOTICING, { kind: "unreachable" }],
  ];

  it.each(CASES)("%s answers %s", async (_name, expected, noticing, health) => {
    const { reader } = fixture({ noticing: () => noticing, decisionHealth: () => health });

    const snapshot = await reader.read();

    expect(snapshot.decision_model).toBe(expected);
  });

  it("answers connected when a used-up quota without a reset time opened on the next local day", async () => {
    const yesterday = new Date(NOW - 24 * 60 * 60_000).toISOString();
    const { reader } = fixture({
      noticing: () => NOTICING,
      decisionHealth: () => ({ kind: "used_up", usedUpAt: yesterday }),
    });

    const snapshot = await reader.read();

    expect(snapshot.decision_model).toBe("connected");
  });

  it("keeps decision_model out of core() and the per-turn context", async () => {
    const { reader } = fixture({
      noticing: () => NOTICING,
      decisionHealth: () => ({ kind: "refused" }),
    });

    const snapshot = await reader.read();
    const core = reader.core(NOW);
    const built = await buildContext(ENV, { reader });

    expect(snapshot.decision_model).toBe("refused");
    expect(core).not.toHaveProperty("decision_model");
    expect(built.clientContext).not.toHaveProperty("decision_model");
    expect(renderClientContext(built.clientContext, NOW)).not.toContain("decision_model");
    expect(Object.keys(snapshot).filter((key) => key.includes("decision"))).toEqual([
      "decision_model",
    ]);
  });
});

describe("state-snapshot — excluded apps while noticing is on", () => {
  const hiddenPorts = (isHidden: boolean) => ({
    hiddenApp: (app?: string) => isHidden && app === "Notes",
  });

  it("leaves an excluded app out of frontmost and perched_on, and keeps them while noticing is off", async () => {
    const hidden = fixture(hiddenPorts(true)).reader;
    const core = hidden.core(NOW);
    const snapshot = await hidden.read();
    expect(core).not.toHaveProperty("frontmost");
    expect(core.body.posture).not.toHaveProperty("perched_on");
    expect(snapshot).not.toHaveProperty("frontmost");
    expect(snapshot.body.posture).not.toHaveProperty("perched_on");

    const shown = fixture(hiddenPorts(false)).reader;
    expect(shown.core(NOW).frontmost).toEqual({
      app: "Notes",
      window_title: "Groceries",
      since: FRONTMOST_SINCE,
    });
    expect(shown.core(NOW).body.posture.perched_on).toEqual({
      app: "Notes",
      window_title: "Groceries",
      edge: "top",
    });
  });
});
