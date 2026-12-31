import { describe, expect, it, vi } from "vitest";
import type { InputContext, StateCore } from "../../contract";
import { setLocale } from "../../ui/i18n";
import type { BusEnvelope } from "../core/event-bus";
import { renderClientContext } from "./client-context-text";
import { buildClientContext, buildContext } from "./context-builder";

const ENV: BusEnvelope = {
  seq_id: 1,
  source: "user_input_source",
  event_name: "user.text",
  ts: 1_717_000_000_000,
  payload: { text: "hello" },
};

const CORE: StateCore = {
  time: "2026-08-18T10:17:05+09:00",
  timezone: "Asia/Seoul",
  body: {
    posture: { state: "standing" },
    since: 1_716_999_000_000,
    for_min: 0,
    place: "desktop",
    holding: null,
    mouth: null,
    away: null,
  },
  output: { voice: "on", bubble: "always" },
  mood: null,
  relations: [],
  together: null,
  last_together: null,
  characters: [],
};

/** A StateReader whose core() states this fixture. */
function readerOf(over: Partial<StateCore> = {}) {
  return {
    core: () => ({ ...CORE, ...over }),
    read: async () => {
      throw new Error("unused");
    },
  };
}

describe("context builder", () => {
  it("builds env.timestamp/timezone and strips screenshot data from the wire shape", async () => {
    const built = await buildContext(ENV, {
      getScreenshot: async () => ({
        enabled: true,
        source: { kind: "monitor", index: 0 },
        data_url: "data:image/png;base64,SHOT",
      }),
    });

    expect(built.clientContext).toEqual({
      env: {
        timestamp: expect.any(String),
        timezone: expect.any(String),
      },
      screenshot: {
        enabled: true,
        source: { kind: "monitor", index: 0 },
      },
      trigger: { kind: "user" },
    });
    expect(built.ctx.screenshot?.data_url).toBe("data:image/png;base64,SHOT");
  });

  it("omits screenshot when the provider is absent", async () => {
    const built = await buildContext(ENV, {});
    expect(built.clientContext.screenshot).toBeUndefined();
  });

  it("omits screenshot when the provider resolves undefined", async () => {
    const built = await buildContext(ENV, { getScreenshot: async () => undefined });
    expect(built.clientContext.screenshot).toBeUndefined();
  });

  it("routes a screenshot provider error to onScreenshotError and still builds context", async () => {
    const onScreenshotError = vi.fn();
    const built = await buildContext(ENV, {
      getScreenshot: async () => {
        throw new Error("capture failed");
      },
      onScreenshotError,
    });

    expect(onScreenshotError).toHaveBeenCalledOnce();
    expect(built.clientContext.screenshot).toBeUndefined();
  });

  it("carries no active_app / active_window_title / posture / recent_apps fields", async () => {
    const built = await buildContext(ENV, {});
    expect(built.clientContext.env).not.toHaveProperty("active_app");
    expect(built.clientContext.env).not.toHaveProperty("active_window_title");
    expect(built.clientContext.env).not.toHaveProperty("posture");
    expect(built.clientContext.env).not.toHaveProperty("recent_apps");
  });

  it("uses the core's time and timezone for the turn env", async () => {
    const built = await buildContext(ENV, { reader: readerOf() });

    expect(built.ctx.env).toEqual({
      timestamp: "2026-08-18T10:17:05+09:00",
      timezone: "Asia/Seoul",
    });
    expect(built.clientContext.env).toEqual({
      timestamp: "2026-08-18T10:17:05+09:00",
      timezone: "Asia/Seoul",
    });
  });

  it("carries env.frontmost from the core reader", async () => {
    const built = await buildContext(ENV, {
      reader: readerOf({
        frontmost: {
          app: "Cursor",
          window_title: "contract.md",
          since: 1_716_999_500_000,
        },
      }),
    });

    expect(built.clientContext.env.frontmost).toEqual({
      app: "Cursor",
      window_title: "contract.md",
      since: 1_716_999_500_000,
    });
  });

  it("omits env.frontmost when the provider is absent or returns undefined", async () => {
    expect((await buildContext(ENV, { reader: readerOf() })).clientContext.env).not.toHaveProperty(
      "frontmost",
    );
    expect((await buildContext(ENV, {})).clientContext.env).not.toHaveProperty("frontmost");
  });

  it("carries the body state from the core reader", async () => {
    const body = {
      posture: { state: "sitting" as const, perched_on: { app: "Notes", edge: "top" as const } },
      since: 1_716_999_000_000,
      for_min: 16,
      place: "desktop" as const,
      holding: "quit_pill" as const,
      mouth: null,
      away: null,
    };
    const built = await buildContext(ENV, { reader: readerOf({ body }) });

    expect(built.clientContext.body_state).toEqual(body);
  });

  it("omits body_state when the provider is absent", async () => {
    const built = await buildContext(ENV, {});
    expect(built.clientContext).not.toHaveProperty("body_state");
  });

  it("carries the core's output, mood and together facts", async () => {
    const mood = {
      emotion_id: "happy" as const,
      intensity: "low" as const,
      reason: "the walk",
      updated_at: 1_716_998_000_000,
    };
    const together = { first_met_on: "2026-11-02", day: 38 };
    const built = await buildContext(ENV, {
      reader: readerOf({
        output: { voice: "off", bubble: "voice_only" },
        mood,
        together,
      }),
    });

    expect(built.clientContext.output).toEqual({ voice: "off", bubble: "voice_only" });
    expect(built.clientContext.mood).toEqual(mood);
    expect(built.clientContext.together).toEqual(together);
  });
});

describe("context builder — tool switches", () => {
  it("carries the switch list from the provider, read again every turn", async () => {
    let allowRequests = true;
    const read = () => [{ id: "relations", on: allowRequests }];

    const first = await buildContext(ENV, { getToolSwitches: read });
    expect(first.clientContext.tool_switches).toEqual([{ id: "relations", on: true }]);

    allowRequests = false;
    const second = await buildContext(ENV, { getToolSwitches: read });
    expect(second.clientContext.tool_switches).toEqual([{ id: "relations", on: false }]);
  });

  it("omits the field when the provider returns an empty list or is absent", async () => {
    const empty = await buildContext(ENV, { getToolSwitches: () => [] });
    expect("tool_switches" in empty.clientContext).toBe(false);

    const absent = await buildContext(ENV, {});
    expect("tool_switches" in absent.clientContext).toBe(false);
  });
});

describe("context builder — relations", () => {
  it("carries the core reader's relation entries, and omits the field when there are none", async () => {
    const relations = [
      { target: "user", attitude: "warm" as const, delta: 1, why: "stayed up", at: 7 },
      { target: "perlica", attitude: "cold" as const, delta: -2, why: "took the chair", at: 8 },
    ];

    const rated = await buildContext(ENV, { reader: readerOf({ relations }) });
    expect(rated.clientContext.relations).toEqual(relations);

    const none = await buildContext(ENV, { reader: readerOf({ relations: [] }) });
    expect("relations" in none.clientContext).toBe(false);
  });
});

describe("context builder — threads waiting", () => {
  const WAITING = {
    total: 3,
    by_source: [
      { source: "claude-code", count: 2 },
      { source: "github-ci", count: 1 },
    ],
  };

  it("carries threads_waiting from the provider on a user turn", async () => {
    const built = await buildContext(ENV, { getThreadsWaiting: () => WAITING });
    expect(built.clientContext.threads_waiting).toEqual(WAITING);
  });

  it("carries threads_waiting on a proactive or signals turn as well", async () => {
    const proactive = await buildContext(
      { ...ENV, event_name: "proactive.idle" },
      { getThreadsWaiting: () => WAITING },
    );
    expect(proactive.clientContext.threads_waiting).toEqual(WAITING);

    const signals = await buildContext(
      { ...ENV, event_name: "signals.batch" },
      { getThreadsWaiting: () => WAITING },
    );
    expect(signals.clientContext.threads_waiting).toEqual(WAITING);
  });

  it("omits threads_waiting when nothing waits or the provider is absent", async () => {
    const zero = await buildContext(ENV, {
      getThreadsWaiting: () => ({ total: 0, by_source: [] }),
    });
    expect("threads_waiting" in zero.clientContext).toBe(false);

    const absent = await buildContext(ENV, {});
    expect("threads_waiting" in absent.clientContext).toBe(false);
  });
});

describe("context builder — threads attached", () => {
  it("carries the Threads a user turn's payload attached, and never on a turn the user did not start", async () => {
    const attached = [
      { id: "gmail:18c2", source: "gmail", title: "Quote reply" },
      { id: "codex:7", source: "codex", title: "Fix the flaky test" },
    ];
    const user = await buildContext(
      { ...ENV, payload: { text: "handle these", threads_attached: attached } },
      {},
    );
    expect(user.clientContext.threads_attached).toEqual(attached);

    const signals = await buildContext(
      { ...ENV, event_name: "signals.batch", payload: { threads_attached: attached } },
      {},
    );
    expect("threads_attached" in signals.clientContext).toBe(false);
  });
});

describe("context builder — open characters", () => {
  it("carries the other open characters from the core reader's characters, read again every turn", async () => {
    let characters = [{ name: "alice", open: true, me: false }];

    const first = await buildContext(ENV, { reader: readerOf({ characters }) });
    expect(first.clientContext.open_characters).toEqual(["alice"]);

    characters = [
      { name: "alice", open: true, me: false },
      { name: "me", open: true, me: true },
      { name: "bob", open: true, me: false },
    ];
    const second = await buildContext(ENV, { reader: readerOf({ characters }) });
    expect(second.clientContext.open_characters).toEqual(["alice", "bob"]);
  });

  it("omits the field when the provider returns none or is absent", async () => {
    const none = await buildContext(ENV, { reader: readerOf({ characters: [] }) });
    expect("open_characters" in none.clientContext).toBe(false);

    const absent = await buildContext(ENV, {});
    expect("open_characters" in absent.clientContext).toBe(false);
  });
});

describe("context builder — do not disturb", () => {
  const local = (h: number, m: number) => new Date(2026, 10, 27, h, m).getTime();

  it.each([
    ["a Rest", { kind: "rest" as const, since: local(21, 10), ends_local: "08:00" }],
    ["a Rest with no recorded start", { kind: "rest" as const }],
    ["an off span", { kind: "off_span" as const, ends_local: "12:00" }],
  ] as const)("carries %s from the core reader, read every turn", async (_name, dnd) => {
    const built = await buildContext(ENV, { reader: readerOf({ do_not_disturb: dnd }) });

    expect(built.clientContext.do_not_disturb).toEqual(dnd);
  });
});

describe("buildClientContext — addressed forwarding", () => {
  const CTX: InputContext = { env: { timestamp: "2026-07-31T14:22:33+09:00", timezone: "UTC" } };

  function addressedEnv(payload: Record<string, unknown>): BusEnvelope {
    return {
      seq_id: 4,
      source: "addressed_source",
      event_name: "addressed.character",
      ts: 1_717_000_000_000,
      payload,
    };
  }

  it.each([
    {},
    { user_message: "  User\nquestion  " },
  ])("carries addressed metadata with %j", (extra) => {
    const client = buildClientContext(
      CTX,
      addressedEnv({
        from: "perlica",
        name: "Perlica",
        line: "natsume, you took my chair",
        ...extra,
      }),
    );

    expect(client.trigger.kind).toBe("addressed");
    expect(client.trigger.addressed).toEqual({
      from: "Perlica",
      text: "natsume, you took my chair",
      ts: 1_717_000_000_000,
      ...extra,
    });
  });

  it("keeps the addressed kind but omits the addressed field when the payload carries no line", () => {
    const client = buildClientContext(CTX, addressedEnv({ from: "perlica", name: "Perlica" }));

    expect(client.trigger.kind).toBe("addressed");
    expect("addressed" in client.trigger).toBe(false);
  });

  it("projects the stamped exchange when both numbers are present and the max is positive, and omits it at max 0", () => {
    const client = buildClientContext(
      CTX,
      addressedEnv({
        from: "perlica",
        name: "Perlica",
        line: "natsume, you took my chair",
        exchange: { used: 3, max: 10 },
      }),
    );

    expect(client.trigger.addressed).toEqual({
      from: "Perlica",
      text: "natsume, you took my chair",
      ts: 1_717_000_000_000,
      exchange: { used: 3, max: 10 },
    });

    const capped = buildClientContext(
      CTX,
      addressedEnv({ from: "perlica", name: "Perlica", line: "hi", exchange: { used: 1, max: 0 } }),
    );

    expect(capped.trigger.addressed).toEqual({
      from: "Perlica",
      text: "hi",
      ts: 1_717_000_000_000,
    });
  });
});

describe("buildClientContext — mention forwarding", () => {
  const CTX: InputContext = { env: { timestamp: "2026-07-31T14:22:33+09:00", timezone: "UTC" } };

  function userEnv(
    payload: Record<string, unknown>,
    event_name = "user.text_submitted",
  ): BusEnvelope {
    return { seq_id: 5, source: "user_input_source", event_name, ts: 1_717_000_000_000, payload };
  }

  it.each(["character", "everyone"] as const)("forwards a %s mention", (mention) => {
    expect(buildClientContext(CTX, userEnv({ text: "hi", mention })).trigger.mention).toBe(mention);
  });

  it.each([
    ["no mention", userEnv({ text: "hi" })],
    ["an unknown mention", userEnv({ text: "hi", mention: "all" })],
    ["a voice event", userEnv({ text: "hi", mention: "everyone" }, "user.voice_segment_ready")],
  ])("omits the field for %s", (_name, env) => {
    expect("mention" in buildClientContext(CTX, env).trigger).toBe(false);
  });
});

describe("buildClientContext — cue forwarding", () => {
  const CTX: InputContext = { env: { timestamp: "2026-07-31T14:22:33+09:00", timezone: "UTC" } };

  function cueEnv(payload: Record<string, unknown>): BusEnvelope {
    return {
      seq_id: 2,
      source: "os_event_watcher",
      event_name: "proactive.touch_chest",
      ts: 1_717_000_000_000,
      payload,
    };
  }

  it("forwards a label-only cue without a context key", () => {
    const client = buildClientContext(CTX, cueEnv({ cue_id: "touch_chest", label: "chest poked" }));

    expect(client.trigger.cue).toEqual({ label: "chest poked" });
    expect("context" in client.trigger.cue!).toBe(false);
  });

  it("projects a drop as a fell trigger with its height, landing and who dropped her", () => {
    const selfFall = buildClientContext(CTX, {
      ...cueEnv({
        cue_id: "dropped",
        label: "dropped from mid-air",
        by_user: false,
        height_px: 320,
        landed_on: "floor",
      }),
      event_name: "proactive.dropped",
    });

    expect(selfFall.trigger).toEqual({
      kind: "fell",
      cue: { label: "dropped from mid-air" },
      height_px: 320,
      landing: { surface: "floor" },
      by_user: false,
    });

    const userDrop = buildClientContext(CTX, {
      ...cueEnv({
        cue_id: "dropped",
        label: "dropped from mid-air",
        by_user: true,
        height_px: 640,
        landed_on: "window",
        app: "Messages",
        window_title: "Chat",
      }),
      event_name: "proactive.dropped",
    });

    expect(userDrop.trigger).toEqual({
      kind: "fell",
      cue: { label: "dropped from mid-air" },
      height_px: 640,
      landing: { surface: "window", app: "Messages", window_title: "Chat" },
      by_user: true,
    });
  });

  it("forwards context when the firing source supplied one", () => {
    const client = buildClientContext(
      CTX,
      cueEnv({ cue_id: "morning", label: "morning call", context: "say good morning" }),
    );

    expect(client.trigger.cue).toEqual({ label: "morning call", context: "say good morning" });
  });

  it("omits the cue when the payload carries no label", () => {
    const client = buildClientContext(CTX, cueEnv({ cue_id: "touch_chest" }));

    expect("cue" in client.trigger).toBe(false);
  });

  it("reduces screenshot meta to enabled + source", () => {
    const client = buildClientContext(
      {
        ...CTX,
        screenshot: {
          enabled: true,
          source: { kind: "monitor", index: 0 },
          data_url: "data:image/png;base64,SHOT",
        },
      },
      cueEnv({}),
    );

    expect(client.screenshot).toEqual({ enabled: true, source: { kind: "monitor", index: 0 } });
  });

  it("projects window and not_attached beside enabled + source, and never emits blocked", () => {
    const client = buildClientContext(
      {
        ...CTX,
        screenshot: {
          enabled: true,
          source: { kind: "front_window" },
          window: { app: "Cursor", title: "contract.md" },
          not_attached: "window_capture_failed",
          blocked: true,
        } as unknown as NonNullable<InputContext["screenshot"]>,
      },
      cueEnv({}),
    );

    expect(client.screenshot).toEqual({
      enabled: true,
      source: { kind: "front_window" },
      window: { app: "Cursor", title: "contract.md" },
      not_attached: "window_capture_failed",
    });
    expect(client.screenshot).not.toHaveProperty("blocked");
  });
});

describe("buildClientContext — screen forwarding", () => {
  const CTX: InputContext = { env: { timestamp: "2026-07-31T14:22:33+09:00", timezone: "UTC" } };

  function screenEnv(
    eventName: string,
    payload: Record<string, unknown>,
    source: BusEnvelope["source"] = "screen_watcher",
  ): BusEnvelope {
    return {
      seq_id: 3,
      source,
      event_name: eventName,
      ts: 1_717_000_000_000,
      payload,
    };
  }

  it("forwards an app_switched transition with the departed app and its dwell", () => {
    const client = buildClientContext(
      CTX,
      screenEnv("proactive.screen_app_switched", {
        transition: "app_switched",
        from_app: "Cursor",
        from_dwell_min: 34,
        dwell_min: 2,
      }),
    );

    expect(client.trigger.kind).toBe("proactive");
    expect(client.trigger.screen).toEqual({
      transition: "app_switched",
      from_app: "Cursor",
      from_dwell_min: 34,
      dwell_min: 2,
    });
  });

  it("forwards a long_session transition without the app_switched-only fields", () => {
    const client = buildClientContext(
      CTX,
      screenEnv("proactive.screen_long_session", { transition: "long_session", dwell_min: 45 }),
    );

    expect(client.trigger.screen).toEqual({ transition: "long_session", dwell_min: 45 });
    expect("from_app" in client.trigger.screen!).toBe(false);
    expect("from_dwell_min" in client.trigger.screen!).toBe(false);
  });

  it("omits screen on non-screen events carrying a screen-shaped payload", () => {
    const client = buildClientContext(
      CTX,
      screenEnv(
        "proactive.tap_bored",
        { transition: "app_switched", dwell_min: 2 },
        "os_event_watcher",
      ),
    );

    expect("screen" in client.trigger).toBe(false);
  });

  it("omits screen on a timer_scheduler idle cue named screen_app_switched", () => {
    const client = buildClientContext(CTX, {
      seq_id: 3,
      source: "timer_scheduler",
      event_name: "proactive.screen_app_switched",
      ts: 1_717_000_000_000,
      payload: {
        cue_id: "screen_app_switched",
        label: "x",
        transition: "app_switched",
        dwell_min: 2,
      },
    });

    expect(client.trigger.screen).toBeUndefined();
  });

  it("omits signals on a timer_scheduler idle cue named tap_bored", () => {
    const client = buildClientContext(CTX, {
      seq_id: 4,
      source: "timer_scheduler",
      event_name: "proactive.tap_bored",
      ts: 1_717_000_000_000,
      payload: {
        cue_id: "tap_bored",
        label: "x",
        signals: [
          {
            envelope: {
              source: "n8n",
              event_type: "t",
              delivery: "batched",
              event_id: "1",
              occurred_at: 1,
            },
            items: [{ k: 1 }],
          },
        ],
      },
    });

    expect(client.trigger.signals).toBeUndefined();
  });

  it("omits screen when the payload is malformed", () => {
    expect(
      "screen" in
        buildClientContext(CTX, screenEnv("proactive.screen_long_session", { dwell_min: 45 }))
          .trigger,
    ).toBe(false);
    expect(
      "screen" in
        buildClientContext(
          CTX,
          screenEnv("proactive.screen_app_switched", { transition: "app_switched" }),
        ).trigger,
    ).toBe(false);
    expect(
      "screen" in
        buildClientContext(
          CTX,
          screenEnv("proactive.screen_app_switched", { transition: "resized", dwell_min: 2 }),
        ).trigger,
    ).toBe(false);
  });
});

describe("buildClientContext — waited members", () => {
  const CTX: InputContext = {
    env: { timestamp: "2026-11-27T12:00:00+09:00", timezone: "Asia/Seoul" },
  };
  const TOP_AT = 1_717_000_000_000;

  function bundleEnv(waited: BusEnvelope[]): BusEnvelope {
    return {
      seq_id: 9,
      source: "timer_scheduler",
      event_name: "schedule.lunch",
      ts: TOP_AT,
      payload: { cue_id: "lunch", label: "Lunch", time: "12:00", waited },
    };
  }

  it("projects each member through the single-trigger projections with its own at", () => {
    const milestone: BusEnvelope = {
      source: "timer_scheduler",
      event_name: "time_milestone.first_activity",
      ts: 2,
      payload: { name: "first_activity", local_time: "08:12" },
    };
    const screen: BusEnvelope = {
      source: "screen_watcher",
      event_name: "proactive.screen_app_switched",
      ts: 3,
      payload: {
        transition: "app_switched",
        app: "Slack",
        from_app: "Cursor",
        from_dwell_min: 34,
        dwell_min: 2,
      },
    };
    const addressed: BusEnvelope = {
      source: "addressed_source",
      event_name: "addressed.character",
      ts: 4,
      payload: { name: "alice", line: "hi" },
    };
    const gesture: BusEnvelope = {
      source: "os_event_watcher",
      event_name: "proactive.touch_face",
      ts: 5,
      payload: { cue_id: "touch_face", label: "face poked", gap_ms: 900_000 },
    };
    const noTs = {
      source: "timer_scheduler",
      event_name: "schedule.tea",
      ts: "6",
    } as unknown as BusEnvelope;
    const relation: BusEnvelope = {
      source: "relation_source",
      event_name: "relation.shift",
      ts: 6,
      payload: { from: "neutral", to: "warm", direction: "rose" },
    };

    const client = buildClientContext(
      CTX,
      bundleEnv([milestone, screen, addressed, gesture, noTs, relation]),
    );

    expect(client.trigger.at).toBe(TOP_AT);
    expect(client.trigger.waited).toEqual([
      { kind: "milestone", at: 2, milestone: { name: "first_activity", local_time: "08:12" } },
      {
        kind: "proactive",
        at: 3,
        screen: {
          transition: "app_switched",
          app: "Slack",
          from_app: "Cursor",
          from_dwell_min: 34,
          dwell_min: 2,
        },
      },
      { kind: "addressed", at: 4, addressed: { from: "alice", text: "hi", ts: 4 } },
      { kind: "touch", at: 5, cue: { label: "face poked" }, idle_elapsed_min: 15 },
      {
        kind: "relation",
        at: 6,
        relation: { from: "neutral", to: "warm", direction: "rose" },
      },
    ]);
  });

  it("preserves playful UI fields on waited members", () => {
    const resisted: BusEnvelope = {
      source: "os_event_watcher",
      event_name: "proactive.ui_resisted",
      ts: 7,
      payload: { action: "quit" },
    };
    const changed: BusEnvelope = {
      source: "os_event_watcher",
      event_name: "proactive.ui_control_changed",
      ts: 8,
      payload: { control: "voice_muted", value: "muted" },
    };
    const quitCancelled: BusEnvelope = {
      source: "os_event_watcher",
      event_name: "proactive.ui_quit_cancelled",
      ts: 9,
      payload: {},
    };

    const client = buildClientContext(CTX, bundleEnv([resisted, changed, quitCancelled]));

    expect(client.trigger.waited).toEqual([
      { kind: "menu", at: 7, ui_resisted: { action: "quit" } },
      { kind: "control", at: 8, ui_control_changed: { control: "voice_muted", value: "muted" } },
      { kind: "menu", at: 9, ui_quit_cancelled: true },
    ]);
  });

  it("projects a letter throw into a waited member", () => {
    const thrown: BusEnvelope = {
      source: "letters_source",
      event_name: "proactive.letter_thrown_away",
      ts: 10,
      payload: {
        text: "Come sit with me by the window",
        written_at: 1_716_999_000_000,
        read_at: null,
        past: false,
      },
    };

    const client = buildClientContext(CTX, bundleEnv([thrown]));

    expect(client.trigger.waited).toEqual([
      {
        kind: "letter",
        at: 10,
        letter_thrown_away: {
          text: "Come sit with me by the window",
          written_at: 1_716_999_000_000,
          read_at: null,
          past: false,
        },
      },
    ]);
  });

  it("projects focus into a waited member", () => {
    const focus: BusEnvelope = {
      source: "focus_source",
      event_name: "focus.ended",
      ts: 10,
      payload: { planned_min: 25, elapsed_min: 18, ended_early: true, break_min: 5 },
    };

    const client = buildClientContext(CTX, bundleEnv([focus]));

    expect(client.trigger.waited).toEqual([
      {
        kind: "focus",
        at: 10,
        focus: { planned_min: 25, elapsed_min: 18, ended_early: true, break_min: 5 },
      },
    ]);
  });

  it("projects signals, urgency and held-until-now onto a waited signals member", () => {
    const groups = [
      {
        envelope: {
          source: "n8n",
          event_type: "ping",
          delivery: "urgent" as const,
          event_id: "f1",
          occurred_at: 1,
        },
        items: [{ a: 1 }],
      },
      {
        envelope: {
          source: "n8n",
          event_type: "ping",
          delivery: "urgent" as const,
          event_id: "f2",
          occurred_at: 2,
        },
        items: [{ b: 2 }],
      },
    ];
    const signals: BusEnvelope = {
      source: "urgent_signal_source",
      event_name: "signals.urgent_catchup",
      ts: 12,
      payload: { signals: groups },
    };

    const client = buildClientContext(CTX, bundleEnv([signals]));

    expect(client.trigger.waited?.[0]).toEqual({
      kind: "signals",
      at: 12,
      signals: groups,
      urgent: true,
      held_until_now: true,
    });
  });

  it("keeps the realized reaction on a waited gesture member", () => {
    const touch: BusEnvelope = {
      source: "os_event_watcher",
      event_name: "proactive.touch_chest",
      ts: 11,
      payload: {
        cue_id: "touch_chest",
        label: "chest poked",
        reacted: { face: "embarrassed", motion: "shy" },
      },
    };

    const client = buildClientContext(CTX, bundleEnv([touch]));

    expect(client.trigger.waited?.[0]).toEqual({
      kind: "touch",
      at: 11,
      cue: { label: "chest poked" },
      reacted: { face: "embarrassed", motion: "shy" },
    });
  });

  it("keeps an empty waited list, and omits both fields without one", () => {
    expect(buildClientContext(CTX, bundleEnv([])).trigger.waited).toEqual([]);

    const plain = buildClientContext(CTX, {
      seq_id: 10,
      source: "timer_scheduler",
      event_name: "schedule.lunch",
      ts: TOP_AT,
      payload: { cue_id: "lunch", label: "Lunch", time: "12:00" },
    });
    expect("waited" in plain.trigger).toBe(false);
    expect("at" in plain.trigger).toBe(false);
  });
});

describe("buildClientContext — signals on a user turn and a waited bundle", () => {
  const CTX: InputContext = {
    env: { timestamp: "2026-11-27T12:00:00+09:00", timezone: "Asia/Seoul" },
  };
  const GROUPS = [
    {
      envelope: {
        source: "n8n",
        event_type: "workflow_done",
        delivery: "batched",
        event_id: "run-1",
        occurred_at: 1,
      },
      items: [{ a: 1 }],
    },
  ];

  it("projects groups that ride on a user turn", () => {
    const client = buildClientContext(CTX, {
      seq_id: 11,
      source: "user_input_source",
      event_name: "user.text_submitted",
      ts: 1,
      payload: { text: "hi", signals: GROUPS },
    });

    expect(client.trigger.signals).toEqual(GROUPS);
  });

  it("projects groups on any envelope that carries waited members", () => {
    const client = buildClientContext(CTX, {
      seq_id: 12,
      source: "timer_scheduler",
      event_name: "schedule.lunch",
      ts: 1,
      payload: { cue_id: "lunch", label: "Lunch", waited: [], signals: GROUPS },
    });

    expect(client.trigger.signals).toEqual(GROUPS);
  });
});

describe("buildClientContext — milestone forwarding", () => {
  const CTX: InputContext = { env: { timestamp: "2026-09-11T08:12:00+09:00", timezone: "UTC" } };

  function milestoneEnv(payload: Record<string, unknown>): BusEnvelope {
    return {
      seq_id: 4,
      source: "timer_scheduler",
      event_name: "time_milestone.first_activity",
      ts: 1_717_000_000_000,
      payload,
    };
  }

  it("maps the event-name prefix to kind 'milestone' and forwards name + local_time", () => {
    const client = buildClientContext(
      CTX,
      milestoneEnv({ name: "first_activity", local_time: "08:12" }),
    );

    expect(client.trigger.kind).toBe("milestone");
    expect(client.trigger.milestone).toEqual({ name: "first_activity", local_time: "08:12" });
  });

  it("forwards the payload's last_together and drops a non-numeric one", () => {
    const numeric = buildClientContext(
      CTX,
      milestoneEnv({
        name: "first_activity",
        local_time: "08:12",
        last_together: 1_717_000_000_000,
      }),
    );
    expect(numeric.trigger.milestone).toEqual({
      name: "first_activity",
      local_time: "08:12",
      last_together: 1_717_000_000_000,
    });

    const nulled = buildClientContext(
      CTX,
      milestoneEnv({ name: "first_activity", local_time: "08:12", last_together: null }),
    );
    expect(nulled.trigger.milestone).toEqual({
      name: "first_activity",
      local_time: "08:12",
      last_together: null,
    });

    const invalid = buildClientContext(
      CTX,
      milestoneEnv({ name: "first_activity", local_time: "08:12", last_together: "08:00" }),
    );
    expect(invalid.trigger.milestone).toEqual({ name: "first_activity", local_time: "08:12" });
  });

  it("carries drained signal groups on a milestone turn", () => {
    const client = buildClientContext(
      CTX,
      milestoneEnv({
        name: "first_activity",
        local_time: "08:12",
        signals: [{ items: [{ skill: "yui-daily-briefing" }] }],
      }),
    );

    expect(client.trigger.signals).toEqual([{ items: [{ skill: "yui-daily-briefing" }] }]);
  });

  it("keeps the kind but omits the milestone field on a malformed payload", () => {
    const malformed: Array<Record<string, unknown>> = [
      { name: "first_activity" },
      { name: "first_activity", local_time: 812 },
      { local_time: "08:12" },
      { name: 1, local_time: "08:12" },
    ];

    for (const payload of malformed) {
      const client = buildClientContext(CTX, milestoneEnv(payload));
      expect(client.trigger.kind).toBe("milestone");
      expect("milestone" in client.trigger).toBe(false);
    }
  });
});

describe("buildClientContext — relation forwarding", () => {
  const CTX: InputContext = { env: { timestamp: "2026-09-11T08:12:00+09:00", timezone: "UTC" } };

  function relationEnv(payload: Record<string, unknown>): BusEnvelope {
    return {
      source: "relation_source",
      event_name: "relation.shift",
      ts: 1_717_000_000_000,
      payload,
    };
  }

  it("maps relation.shift to kind 'relation' and forwards from, to and direction", () => {
    const client = buildClientContext(
      CTX,
      relationEnv({ from: "neutral", to: "warm", direction: "rose" }),
    );

    expect(client.trigger.kind).toBe("relation");
    expect(client.trigger.relation).toEqual({ from: "neutral", to: "warm", direction: "rose" });
  });

  it("keeps the kind but omits the relation field unless two attitudes and a direction came", () => {
    const malformed: Array<Record<string, unknown>> = [
      { from: "neutral", to: "warm" },
      { from: "neutral", direction: "rose" },
      { to: "warm", direction: "rose" },
      { from: "none", to: "warm", direction: "rose" },
      { from: "neutral", to: "warm", direction: "up" },
    ];

    for (const payload of malformed) {
      const client = buildClientContext(CTX, relationEnv(payload));

      expect(client.trigger.kind).toBe("relation");
      expect("relation" in client.trigger).toBe(false);
    }
  });
});

describe("buildClientContext — focus forwarding", () => {
  const CTX: InputContext = { env: { timestamp: "2026-09-11T08:12:00+09:00", timezone: "UTC" } };

  function focusEnv(payload: Record<string, unknown>): BusEnvelope {
    return {
      source: "focus_source",
      event_name: "focus.ended",
      ts: 1_717_000_000_000,
      payload,
    };
  }

  it.each([
    [{ planned_min: 25, elapsed_min: 18, ended_early: true, break_min: 5 }],
    [{ planned_min: 50, elapsed_min: 50, ended_early: false, break_min: 10 }],
  ])("maps focus.ended to kind 'focus' and forwards %o", (payload) => {
    const client = buildClientContext(
      CTX,
      focusEnv({ ...payload, focus_started_at: 1_716_999_000_000, expires_at: 1_717_000_300_000 }),
    );

    expect(client.trigger).toEqual({ kind: "focus", focus: payload });
  });

  it("maps focus.break_ended to kind 'focus' and forwards its Focus without the expiry", () => {
    const client = buildClientContext(CTX, {
      ...focusEnv({ planned_min: 25, expires_at: 1_717_000_060_000 }),
      event_name: "focus.break_ended",
    });

    expect(client.trigger).toEqual({
      kind: "focus",
      focus_break_ended: { planned_min: 25 },
    });
  });

  it.each<[string, Record<string, unknown>]>([
    ["missing ended_early", { planned_min: 25, elapsed_min: 25, break_min: 5 }],
    [
      "non-numeric planned_min",
      { planned_min: "25", elapsed_min: 25, ended_early: false, break_min: 5 },
    ],
    [
      "unsupported planned_min",
      { planned_min: 12, elapsed_min: 12, ended_early: false, break_min: 5 },
    ],
    ["negative elapsed_min", { planned_min: 25, elapsed_min: -1, ended_early: true, break_min: 5 }],
    ["missing break_min", { planned_min: 25, elapsed_min: 25, ended_early: false }],
  ])("keeps kind 'focus' without focus field on %s", (_label, payload) => {
    const client = buildClientContext(CTX, focusEnv(payload));

    expect(client.trigger.kind).toBe("focus");
    expect("focus" in client.trigger).toBe(false);
  });
});

describe("buildClientContext — playful UI forwarding", () => {
  const CTX: InputContext = { env: { timestamp: "2026-12-17T20:00:00+09:00", timezone: "UTC" } };

  function playfulEnv(eventName: string, payload: Record<string, unknown>): BusEnvelope {
    return {
      seq_id: 21,
      source: "os_event_watcher",
      event_name: eventName,
      ts: 1_717_000_000_000,
      payload,
    };
  }

  it("projects a resisted control's human label and omits the field when the action is not text", () => {
    const valid = buildClientContext(CTX, playfulEnv("proactive.ui_resisted", { action: "Rest" }));
    expect(valid.trigger.kind).toBe("menu");
    expect(valid.trigger.ui_resisted).toEqual({ action: "Rest" });

    for (const payload of [{}, { action: { id: "Rest" } }, { action: "  " }]) {
      const client = buildClientContext(CTX, playfulEnv("proactive.ui_resisted", payload));
      expect(client.trigger.kind).toBe("menu");
      expect("ui_resisted" in client.trigger).toBe(false);
    }
  });

  it("projects the Quit cancel as a menu turn with the spoken aside and faces shown", () => {
    const client = buildClientContext(
      CTX,
      playfulEnv("proactive.ui_quit_cancelled", {
        reacted: { face: "happy", said: "Wait, really?" },
      }),
    );
    expect(client.trigger.kind).toBe("menu");
    expect(client.trigger.ui_quit_cancelled).toBe(true);
    expect(client.trigger.reacted).toEqual({ face: "happy", said: "Wait, really?" });

    const quiet = buildClientContext(
      CTX,
      playfulEnv("proactive.ui_quit_cancelled", { reacted: { face: "happy" } }),
    );
    expect(quiet.trigger.reacted).toEqual({ face: "happy" });
  });

  it("projects a changed control's kind and value and omits the field when either is not text or not a known kind", () => {
    const valid = buildClientContext(
      CTX,
      playfulEnv("proactive.ui_control_changed", { control: "voice_muted", value: "muted" }),
    );
    expect(valid.trigger.kind).toBe("control");
    expect(valid.trigger.ui_control_changed).toEqual({ control: "voice_muted", value: "muted" });

    for (const payload of [
      {},
      { control: "voice_muted" },
      { control: ["voice"], value: "muted" },
      { control: "voice_muted", value: "  " },
      { control: "unknown_control", value: "on" },
    ]) {
      const client = buildClientContext(CTX, playfulEnv("proactive.ui_control_changed", payload));
      expect(client.trigger.kind).toBe("control");
      expect("ui_control_changed" in client.trigger).toBe(false);
    }
  });

  it("projects a letter throw's payload and omits the field when its shape is wrong", () => {
    const thrownEnv = (payload: Record<string, unknown>): BusEnvelope => ({
      seq_id: 22,
      source: "letters_source",
      event_name: "proactive.letter_thrown_away",
      ts: 1_717_000_000_000,
      payload,
    });
    const payload = {
      text: "Come sit with me by the window",
      written_at: 1_716_999_000_000,
      read_at: null,
      past: false,
    };
    const valid = buildClientContext(CTX, thrownEnv(payload));
    expect(valid.trigger.kind).toBe("letter");
    expect(valid.trigger.letter_thrown_away).toEqual(payload);

    for (const invalid of [
      {},
      { ...payload, text: 42 },
      { ...payload, written_at: "yesterday" },
      { ...payload, read_at: "later" },
      { ...payload, past: "no" },
    ]) {
      const client = buildClientContext(CTX, thrownEnv(invalid));
      expect(client.trigger.kind).toBe("letter");
      expect("letter_thrown_away" in client.trigger).toBe(false);
    }
  });

  it("projects the realized reaction stamped on a gesture envelope and the hidden hold duration", () => {
    const client = buildClientContext(CTX, {
      ...playfulEnv("proactive.head_pat", {
        cue_id: "head_pat",
        label: "head patted",
        duration_s: 2,
        reacted: { face: "relaxed", motion: "head_pat" },
      }),
    });
    expect(client.trigger.kind).toBe("touch");
    expect(client.trigger.duration_s).toBe(2);
    expect(client.trigger.reacted).toEqual({ face: "relaxed", motion: "head_pat" });
  });

  it("marks an urgent and a catch-up signals turn", () => {
    const groups = [
      {
        envelope: {
          source: "n8n",
          event_type: "ping",
          delivery: "urgent" as const,
          event_id: "f1",
          occurred_at: 1_717_000_000_000,
        },
        items: [{ ok: true }],
      },
    ];
    const urgent = buildClientContext(CTX, {
      source: "urgent_signal_source",
      event_name: "signals.urgent",
      ts: 1_717_000_000_000,
      payload: { signals: groups },
    });
    expect(urgent.trigger.urgent).toBe(true);
    expect(urgent.trigger.held_until_now).toBeUndefined();

    const heldCatchup = buildClientContext(CTX, {
      source: "urgent_signal_source",
      event_name: "signals.urgent_catchup",
      ts: 1_717_000_000_000,
      payload: {
        signals: [{ ...groups[0], envelope: { ...groups[0].envelope, delivery: "batched" } }],
      },
    });
    expect(heldCatchup.trigger.urgent).toBe(true);
    expect(heldCatchup.trigger.held_until_now).toBe(true);
  });

  it.each([
    [
      "a resisted control",
      "proactive.ui_resisted",
      { action: 42 },
      "ui_resisted",
      { action: "42" },
    ],
    [
      "a changed control",
      "proactive.ui_control_changed",
      { control: "click_through", value: true },
      "ui_control_changed",
      { control: "click_through", value: "true" },
    ],
  ] as const)("coerces %s scalar payload values to text", (_label, eventName, payload, field, expected) => {
    const client = buildClientContext(CTX, playfulEnv(eventName, payload));
    expect(client.trigger[field]).toEqual(expected);
  });
});

describe("context builder — previous turn", () => {
  it("carries a previous turn that ended interrupted", async () => {
    const previous = {
      event_name: "time_milestone.first_activity",
      ended: "interrupted",
      ts: 1_717_000_000_000,
    } as const;
    const built = await buildContext(ENV, { getPrevious: () => previous });
    expect(built.clientContext.previous).toEqual(previous);
  });

  it("carries a previous turn that ended failed", async () => {
    const previous = {
      event_name: "user.text_submitted",
      ended: "failed",
      ts: 1_717_000_000_000,
    } as const;
    const built = await buildContext(ENV, { getPrevious: () => previous });
    expect(built.clientContext.previous).toEqual(previous);
  });

  it("omits a previous turn that ended complete", async () => {
    const built = await buildContext(ENV, {
      getPrevious: () => ({
        event_name: "user.text_submitted",
        ended: "complete",
        ts: 1_717_000_000_000,
      }),
    });
    expect("previous" in built.clientContext).toBe(false);
  });

  it("omits the field when the slot is empty", async () => {
    const built = await buildContext(ENV, { getPrevious: () => undefined });
    expect("previous" in built.clientContext).toBe(false);
  });

  it("omits the field when no provider is wired", async () => {
    const built = await buildContext(ENV, {});
    expect("previous" in built.clientContext).toBe(false);
  });
});

describe("cue turn — complete client_context text at a fixed clock", () => {
  const NOW = 1_717_000_600_000;
  const CTX: InputContext = {
    env: { timestamp: "2026-07-31T09:30:00+09:00", timezone: "Asia/Seoul" },
    screenshot: { enabled: true, source: { kind: "monitor", index: 0 }, data_url: "data:x" },
  };
  const BODY = {
    posture: { state: "sitting" as const, perched_on: { app: "Cursor" } },
    since: NOW - 720_000,
    for_min: 12,
    place: "desktop" as const,
    holding: null,
    mouth: null,
    away: null,
  };
  const FRONTMOST = { app: "Google Chrome", window_title: "Inbox", since: NOW - 240_000 };

  function text(env: BusEnvelope): string {
    return renderClientContext(
      buildClientContext(CTX, env, { body: BODY, frontmost: FRONTMOST }),
      NOW,
    );
  }

  it("renders a schedule cue and a proactive cue", () => {
    const schedule = text({
      source: "timer_scheduler",
      event_name: "schedule.morning",
      ts: NOW,
      payload: {
        cue_id: "morning",
        label: "morning call",
        context: "say good morning",
      },
    });
    expect(schedule).toBe(
      [
        "time: 2026-07-31T09:30:00+09:00 (Asia/Seoul)",
        'frontmost: Google Chrome — "Inbox" (for 4min)',
        "screenshot source: monitor 0",
        "body: sitting on the top edge of Cursor (for 12min); the pose holds: a cue's emotion_id plays, its motion_id is dropped",
        'trigger: schedule cue "morning call"',
        "cue note (written by the user): say good morning",
      ].join("\n"),
    );

    const proactive = text({
      source: "timer_scheduler",
      event_name: "proactive.mid_check",
      ts: NOW,
      payload: {
        cue_id: "mid_check",
        label: "check in",
        context: "ask how it is going",
        gap_ms: 1_260_000,
      },
    });
    expect(proactive).toBe(
      [
        "time: 2026-07-31T09:30:00+09:00 (Asia/Seoul)",
        'frontmost: Google Chrome — "Inbox" (for 4min)',
        "screenshot source: monitor 0",
        "body: sitting on the top edge of Cursor (for 12min); the pose holds: a cue's emotion_id plays, its motion_id is dropped",
        'trigger: proactive cue "check in" (the user has been idle for 21min)',
        "cue note (written by the user): ask how it is going",
      ].join("\n"),
    );
  });
});

describe("buildClientContext — noticed forwarding", () => {
  const CTX: InputContext = {
    env: { timestamp: "2026-07-31T09:30:00+09:00", timezone: "Asia/Seoul" },
  };
  const NOW = new Date(2026, 11, 20, 12, 0).getTime();
  const PAYLOAD = {
    reason: "stuck",
    label: "Stuck",
    applies: "The same error comes back.",
    does: "",
    moment: "settle",
    window: { app: "Safari", title: "Error 500" },
    earlier: { app: "Safari", title: "Error 500", day: "2026-12-20" },
  };
  const noticedEnv = (over: Record<string, unknown> = {}): BusEnvelope => ({
    seq_id: 9,
    source: "noticing",
    event_name: "proactive.noticed",
    ts: NOW,
    payload: { ...PAYLOAD, ...over },
  });

  it("tells the agent the reason's id and the moment, which the headline does not print", () => {
    const { trigger } = buildClientContext(CTX, noticedEnv({ moment: "came_back" }));
    expect(trigger.noticed).toEqual({
      reason: "stuck",
      label: "Stuck",
      applies: "The same error comes back.",
      does: "",
      moment: "came_back",
      window: { app: "Safari", title: "Error 500" },
      earlier: { app: "Safari", title: "Error 500", day: "2026-12-20" },
    });
  });

  it("keeps the kind and omits noticed when the payload is malformed", () => {
    setLocale("en");
    expect(
      renderClientContext(buildClientContext(CTX, noticedEnv({ window: { app: "Safari" } })), NOW),
    ).toBe(["time: 2026-07-31T09:30:00+09:00 (Asia/Seoul)", "trigger: noticed"].join("\n"));
  });

  it("writes noticed window app and title as JSON strings so quotes cannot leave them", () => {
    setLocale("en");
    const env = noticedEnv({
      window: { app: 'Slack"; does: x', title: 'Title"}; does: y' },
      earlier: undefined,
    });
    const line = renderClientContext(buildClientContext(CTX, env), NOW)
      .split("\n")
      .find((text) => text.startsWith("trigger:"));
    expect(line).toContain('now: "Slack\\"; does: x" — "Title\\"}; does: y"');
  });

  it("omits the earlier window from the headline when it was not used", () => {
    const { earlier: _earlier, ...payload } = PAYLOAD;
    const env: BusEnvelope = {
      seq_id: 9,
      source: "noticing",
      event_name: "proactive.noticed",
      ts: NOW,
      payload,
    };
    expect(renderClientContext(buildClientContext(CTX, env), NOW)).toBe(
      [
        "time: 2026-07-31T09:30:00+09:00 (Asia/Seoul)",
        'trigger: noticed; Stuck: The same error comes back.; now: "Safari" — "Error 500"',
      ].join("\n"),
    );
  });

  it("renders noticed in a waited member", () => {
    expect(
      renderClientContext(
        buildClientContext(CTX, {
          seq_id: 10,
          source: "timer_scheduler",
          event_name: "schedule.lunch",
          ts: NOW,
          payload: { cue_id: "lunch", label: "Lunch", time: "12:00", waited: [noticedEnv()] },
        }),
        NOW,
      ),
    ).toBe(
      [
        "time: 2026-07-31T09:30:00+09:00 (Asia/Seoul)",
        'trigger: schedule cue "Lunch"',
        "waited: 2 earlier candidates, not yet spoken to",
        'waited: noticed; Stuck: The same error comes back.; now: "Safari" — "Error 500"; earlier: "Safari" — "Error 500" (2026-12-20) (0min ago, at 12:00 local)',
      ].join("\n"),
    );
  });
});

describe("context builder — excluded apps while noticing is on", () => {
  const NOTES: BusEnvelope = {
    seq_id: 1,
    source: "screen_watcher",
    event_name: "proactive.screen_app_switched",
    ts: 1_717_000_000_000,
    payload: { transition: "app_switched", app: "Notes", from_app: "Notes", dwell_min: 5 },
  };
  const DROPPED: BusEnvelope = {
    seq_id: 2,
    source: "os_event_watcher",
    event_name: "proactive.dropped",
    ts: 1_717_000_000_000,
    payload: {
      landed_on: "window",
      app: "Notes",
      window_title: "Groceries",
      height_px: 12,
      by_user: false,
    },
  };
  const reader = readerOf({
    frontmost: { app: "Notes", window_title: "Groceries", since: 1 },
    body: {
      posture: {
        state: "sitting",
        perched_on: { app: "Notes", window_title: "Groceries", edge: "top" },
      },
      since: 1,
      for_min: 2,
      place: "desktop",
      holding: null,
      mouth: null,
      away: null,
    },
  });

  it("leaves an excluded app's windows out of the client context and keeps them while noticing is off", async () => {
    const built = (isHidden: boolean) =>
      buildContext(DROPPED, {
        reader,
        hiddenApp: (app) => isHidden && app === "Notes",
        getScreenshot: async () =>
          isHidden
            ? { enabled: true, source: { kind: "front_window" }, not_attached: "app_excluded" }
            : {
                enabled: true,
                source: { kind: "front_window" },
                window: { app: "Notes", title: "Groceries" },
              },
      });

    const hidden = (await built(true)).clientContext;
    expect(hidden.env).not.toHaveProperty("frontmost");
    expect(hidden.body_state?.posture).not.toHaveProperty("perched_on");
    expect(hidden.screenshot).toEqual({
      enabled: true,
      source: { kind: "front_window" },
      not_attached: "app_excluded",
    });
    expect(hidden.trigger).not.toHaveProperty("landing");

    const shown = (await built(false)).clientContext;
    expect(shown.env.frontmost).toEqual({ app: "Notes", window_title: "Groceries", since: 1 });
    expect(shown.body_state?.posture.perched_on).toEqual({
      app: "Notes",
      window_title: "Groceries",
      edge: "top",
    });
    expect(shown.screenshot).toEqual({
      enabled: true,
      source: { kind: "front_window" },
      window: { app: "Notes", title: "Groceries" },
    });
    expect(shown.trigger.landing).toEqual({
      surface: "window",
      app: "Notes",
      window_title: "Groceries",
    });
  });

  it("leaves an excluded app's screen transition and noticed windows out of the client context", async () => {
    const hidden = async (env: BusEnvelope) =>
      (
        await buildContext(env, {
          reader,
          hiddenApp: (app) => app === "Notes",
        })
      ).clientContext;
    const screen = await hidden(NOTES);
    expect(screen.trigger.screen).toEqual({ transition: "app_switched", dwell_min: 5 });

    const noticed = await hidden({
      seq_id: 3,
      source: "noticing",
      event_name: "proactive.noticed",
      ts: 1_717_000_000_000,
      payload: {
        reason: "stuck",
        label: "Stuck",
        applies: "The same error comes back.",
        moment: "settle",
        window: { app: "Notes", title: "Groceries" },
        earlier: { app: "Notes", title: "Groceries", day: "2026-12-20" },
      },
    });
    expect(noticed.trigger.noticed?.window).toBeUndefined();
    expect(noticed.trigger.noticed?.earlier).toBeUndefined();
  });
});
