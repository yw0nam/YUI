/**
 * screen-source.test.ts — frontmost-app transition firing source.
 *
 * Locks behavior over the shared `os_event` channel (`os_idle_tick` carrying frontmost fields):
 *  - app_switched: previous app held >= prev_dwell_ms, new app then settles settle_ms.
 *  - long_session: same app foreground for long_session_ms, re-marking each period.
 *  - app identity only — a window-title change is never a transition and never restarts dwell.
 *  - suppression reasons: disabled / not_present; every other transition pushes.
 *  - a suppressed long_session mark is skipped, not queued.
 *  - absence resets the dwell and long-session clocks; time away never counts.
 *  - every fire re-anchors the idle-cue gap via noteInteraction.
 */

import { describe, expect, it, vi } from "vitest";
import type { ScreenConfig } from "../../../config/validators/screen";
import type { InputContext } from "../../../contract";
import { buildClientContext } from "../../../dispatcher/backend/context-builder";
import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import { createScreenSource } from "./screen-source";

const MIN = 60_000;
const PRESENT_MAX = 10_000;
const AWAY = 600_000;

const CFG: ScreenConfig = {
  prev_dwell_ms: 10 * MIN,
  settle_ms: 90_000,
  long_session_ms: 45 * MIN,
};

function fakeBus(): { bus: Pick<EventBus, "push">; pushed: BusEnvelope[] } {
  const pushed: BusEnvelope[] = [];
  return {
    bus: {
      push: vi.fn((e: BusEnvelope) => {
        pushed.push(e);
        return true;
      }),
    },
    pushed,
  };
}

function fakeListen(): {
  listen: OsEventListen;
  emit: (p: OsEventPayload) => void;
  unlisten: ReturnType<typeof vi.fn>;
} {
  let handler: ((e: { payload: OsEventPayload }) => void) | undefined;
  const unlisten = vi.fn();
  const listen: OsEventListen = vi.fn(async (_event, h) => {
    handler = h;
    return unlisten;
  });
  return { listen, emit: (payload) => handler?.({ payload }), unlisten };
}

function tick(
  app: string | undefined,
  os_idle_ms: number | null = 500,
  title = "window",
): OsEventPayload {
  return {
    event_name: "os_idle_tick",
    ts: 0,
    data: {
      os_idle_ms,
      ...(app === undefined ? {} : { frontmost_app: app, frontmost_title: title }),
    },
  };
}

/** Source over a fake channel plus a controllable clock. `at` sets the tick timestamp. */
function setup(over: Partial<Parameters<typeof createScreenSource>[0]> = {}) {
  const { bus, pushed } = fakeBus();
  const { listen, emit, unlisten } = fakeListen();
  const noteInteraction = vi.fn();
  const onRefused = vi.fn();
  let t = 0;
  const src = createScreenSource({
    bus,
    present_max_idle_ms: PRESENT_MAX,
    getConfig: () => CFG,
    isEnabled: () => true,
    noteInteraction,
    listen,
    now: () => t,
    onRefused,
    ...over,
  });
  return {
    src,
    pushed,
    unlisten,
    noteInteraction,
    onRefused,
    at(ms: number, payload: OsEventPayload) {
      t = ms;
      emit(payload);
    },
  };
}

describe("screen_source — app_switched", () => {
  it("fires once the departed app's dwell and the new app's settle are both met", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(10 * MIN, tick("Slack")); // identity change arms the pending switch
    expect(s.pushed).toHaveLength(0);

    s.at(10 * MIN + 89_000, tick("Slack")); // still settling
    expect(s.pushed).toHaveLength(0);

    s.at(10 * MIN + 90_000, tick("Slack"));
    expect(s.pushed).toHaveLength(1);
    expect(s.pushed[0]).toMatchObject({
      source: "screen_watcher",
      event_name: "proactive.screen_app_switched",
      ts: 10 * MIN + 90_000,
      payload: {
        transition: "app_switched",
        from_app: "Cursor",
        from_dwell_min: 10,
        dwell_min: 2,
      },
    });
  });

  it("does not fire when the departed app held the foreground for less than prev_dwell_ms", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(10 * MIN - 1, tick("Slack"));
    s.at(10 * MIN - 1 + 90_000, tick("Slack"));
    expect(s.pushed).toHaveLength(0);
  });

  it("consumes the pending switch at settle — a rejected switch never fires later", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(5 * MIN, tick("Slack")); // departed dwell too short
    s.at(5 * MIN + 90_000, tick("Slack"));
    s.at(30 * MIN, tick("Slack"));
    expect(s.pushed).toHaveLength(0);
  });

  it("carries no cue — screen turns describe the transition, not an authored cue", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(10 * MIN, tick("Slack"));
    s.at(10 * MIN + 90_000, tick("Slack"));
    expect(s.pushed[0]?.payload).not.toHaveProperty("cue_id");
    expect(s.pushed[0]?.payload).not.toHaveProperty("label");
  });

  it("carries the destination app, so the bubble can name where the user went", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(10 * MIN, tick("Slack"));
    s.at(10 * MIN + 90_000, tick("Slack"));
    expect(s.pushed[0]?.payload).toMatchObject({ transition: "app_switched", app: "Slack" });
  });
});

describe("screen_source — app identity is the only clock", () => {
  it("treats a window-title change as no transition and keeps the dwell running", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor", 500, "a.ts"));
    s.at(5 * MIN, tick("Cursor", 500, "b.ts"));
    s.at(9 * MIN, tick("Cursor", 500, "c.ts"));
    expect(s.pushed).toHaveLength(0);

    // Dwell is measured from the app taking focus, not from the last title restamp.
    s.at(10 * MIN, tick("Slack"));
    s.at(10 * MIN + 90_000, tick("Slack"));
    expect(s.pushed).toHaveLength(1);
    expect(s.pushed[0]?.payload).toMatchObject({ from_app: "Cursor", from_dwell_min: 10 });
  });

  it("holds the dwell across a tick with no frontmost app (desktop shown)", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(5 * MIN, tick(undefined));
    s.at(10 * MIN, tick("Slack"));
    s.at(10 * MIN + 90_000, tick("Slack"));
    expect(s.pushed).toHaveLength(1);
    expect(s.pushed[0]?.payload).toMatchObject({ from_app: "Cursor", from_dwell_min: 10 });
  });
});

describe("screen_source — long_session", () => {
  it("marks at long_session_ms and re-marks each period", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(45 * MIN - 1, tick("Cursor"));
    expect(s.pushed).toHaveLength(0);

    s.at(45 * MIN, tick("Cursor"));
    expect(s.pushed).toHaveLength(1);
    // The accepted fire itself never reaches the refuser.
    expect(s.onRefused).not.toHaveBeenCalled();
    expect(s.pushed[0]).toMatchObject({
      event_name: "proactive.screen_long_session",
      payload: { transition: "long_session", dwell_min: 45 },
    });
    expect(s.pushed[0]?.payload).not.toHaveProperty("from_app");
    expect(s.pushed[0]?.payload).not.toHaveProperty("from_dwell_min");

    s.at(90 * MIN, tick("Cursor"));
    expect(s.pushed).toHaveLength(2);
    expect(s.pushed[1]?.payload).toMatchObject({ dwell_min: 90 });
  });

  it("restarts the session clock when the frontmost app changes", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(5 * MIN, tick("Slack")); // dwell too short to be a switch, but it restarts the session
    s.at(45 * MIN, tick("Slack"));
    expect(s.pushed).toHaveLength(0);

    s.at(50 * MIN, tick("Slack"));
    expect(s.pushed).toHaveLength(1);
    expect(s.pushed[0]?.payload).toMatchObject({ transition: "long_session", dwell_min: 45 });
  });
});

describe("screen_source — suppression", () => {
  it("never fires while the enabled flag is off", async () => {
    const s = setup({ isEnabled: () => false });
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(45 * MIN, tick("Cursor"));
    expect(s.pushed).toHaveLength(0);
  });

  it("gives no moment for a hidden app, never uses it as from_app, and logs no app name", async () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const s = setup({ hiddenApp: (app) => app === "Slack" });
    await s.src.start();

    s.at(0, tick("Slack"));
    s.at(45 * MIN, tick("Slack"));
    expect(s.pushed).toHaveLength(0);

    s.at(45 * MIN + 1_000, tick("Cursor"));
    s.at(50 * MIN, tick("Cursor"));
    s.at(55 * MIN, tick("Cursor"));
    s.at(55 * MIN + 90_000, tick("Cursor"));
    expect(s.pushed).toHaveLength(0);

    s.at(60 * MIN, tick("Notes"));
    s.at(60 * MIN + 90_000, tick("Notes"));
    expect(s.pushed).toHaveLength(1);
    expect(s.pushed[0]?.payload).toMatchObject({ transition: "app_switched", app: "Notes" });
    expect(s.pushed[0]?.payload?.from_app).toBeUndefined();

    const logged = [...debug.mock.calls, ...info.mock.calls].flat().join(" ");
    expect(logged).not.toMatch(/Slack|Cursor|Notes/);
    debug.mockRestore();
    info.mockRestore();
  });

  it("never fires while the user is away", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(10 * MIN, tick("Slack"));
    s.at(10 * MIN + 90_000, tick("Slack", AWAY)); // settles on an away tick
    expect(s.pushed).toHaveLength(0);
  });

  it("ignores ticks carrying no idle reading (no presence signal)", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(45 * MIN, tick("Cursor", null));
    expect(s.pushed).toHaveLength(0);

    s.at(45 * MIN, tick("Cursor"));
    expect(s.pushed).toHaveLength(1);
  });
});

describe("screen_source — refused fires", () => {
  it("hands a not_present fire's envelope to onRefused, and refuses nothing while disabled", async () => {
    const away = setup();
    await away.src.start();

    away.at(0, tick("Cursor"));
    away.at(10 * MIN, tick("Slack"));
    away.at(10 * MIN + 90_000, tick("Slack", AWAY));

    expect(away.pushed).toHaveLength(0);
    expect(away.onRefused).toHaveBeenCalledOnce();
    expect(away.onRefused).toHaveBeenCalledWith({
      source: "screen_watcher",
      event_name: "proactive.screen_app_switched",
      ts: 10 * MIN + 90_000,
      payload: {
        transition: "app_switched",
        app: "Slack",
        dwell_min: 2,
        from_app: "Cursor",
        from_dwell_min: 10,
      },
    });

    const off = setup({ isEnabled: () => false });
    await off.src.start();
    off.at(0, tick("Cursor"));
    off.at(45 * MIN, tick("Cursor"));
    expect(off.onRefused).not.toHaveBeenCalled();
  });

  it("swallows a throwing onRefused and keeps ticking", async () => {
    const onRefused = vi.fn(() => {
      throw new Error("disk full");
    });
    const s = setup({ onRefused });
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(10 * MIN, tick("Slack"));
    expect(() => s.at(10 * MIN + 90_000, tick("Slack", AWAY))).not.toThrow();

    expect(onRefused).toHaveBeenCalledOnce();
  });
});

describe("screen_source — absence resets the clocks", () => {
  it("never counts dwell accrued before an absence toward a post-return switch", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(20 * MIN, tick("Cursor", AWAY)); // presence lapses
    s.at(21 * MIN, tick("Cursor")); // returns — dwell restarts here
    s.at(25 * MIN, tick("Slack")); // Cursor has only held 4 min since the return
    s.at(25 * MIN + 90_000, tick("Slack"));
    expect(s.pushed).toHaveLength(0);
  });

  it("drops the pre-absence session time so time away never counts", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(30 * MIN, tick("Cursor", AWAY));
    s.at(40 * MIN, tick("Cursor"));
    s.at(45 * MIN, tick("Cursor"));
    expect(s.pushed).toHaveLength(0);

    s.at(85 * MIN, tick("Cursor"));
    expect(s.pushed).toHaveLength(1);
    expect(s.pushed[0]?.payload).toMatchObject({ dwell_min: 45 });
  });
});

describe("screen_source — absence is quiet", () => {
  it("logs no transition while the same app stays frontmost across away ticks", async () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    const s = setup();
    await s.src.start();

    s.at(0, tick("Code"));
    debug.mockClear();
    s.at(5 * MIN, tick("Code", AWAY));
    s.at(5 * MIN + 5_000, tick("Code", AWAY));
    s.at(5 * MIN + 10_000, tick("Code", AWAY));
    expect(debug).not.toHaveBeenCalledWith(
      expect.stringContaining("transition"),
      expect.anything(),
    );
    debug.mockRestore();
  });
});

describe("screen_source — pile-on avoidance", () => {
  it("re-anchors the idle-cue gap on every fire", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(45 * MIN, tick("Cursor"));
    expect(s.noteInteraction).toHaveBeenCalledTimes(1);

    s.at(90 * MIN, tick("Cursor"));
    expect(s.noteInteraction).toHaveBeenCalledTimes(2);
  });

  it("does not re-anchor when the fire was suppressed", async () => {
    const s = setup({ isEnabled: () => false });
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(45 * MIN, tick("Cursor"));
    expect(s.noteInteraction).not.toHaveBeenCalled();
  });
});

describe("screen_source — lifecycle", () => {
  it("subscribes once and releases the subscription on stop", async () => {
    const s = setup();
    await s.src.start();
    await s.src.start();

    s.src.stop();
    expect(s.unlisten).toHaveBeenCalledTimes(1);
  });

  it("degrades to a no-op when the channel cannot be subscribed", async () => {
    const src = createScreenSource({
      bus: fakeBus().bus,
      present_max_idle_ms: PRESENT_MAX,
      getConfig: () => CFG,
      isEnabled: () => true,
      listen: vi.fn(async () => {
        throw new Error("no tauri");
      }),
    });
    await expect(src.start()).resolves.toBeUndefined();
    expect(() => src.stop()).not.toThrow();
  });
});

describe("screen_source — envelope reaches the backend contract", () => {
  const CTX: InputContext = { env: { timestamp: "2026-08-16T14:22:33+09:00", timezone: "UTC" } };

  it("produces a client context carrying trigger.screen and no cue", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(10 * MIN, tick("Slack"));
    s.at(10 * MIN + 90_000, tick("Slack"));

    const client = buildClientContext(CTX, s.pushed[0]!);
    expect(client.trigger.kind).toBe("proactive");
    expect(client.trigger.screen).toEqual({
      transition: "app_switched",
      app: "Slack",
      from_app: "Cursor",
      from_dwell_min: 10,
      dwell_min: 2,
    });
    expect("cue" in client.trigger).toBe(false);
  });

  it("produces a long_session context without the app_switched-only fields", async () => {
    const s = setup();
    await s.src.start();

    s.at(0, tick("Cursor"));
    s.at(45 * MIN, tick("Cursor"));

    const client = buildClientContext(CTX, s.pushed[0]!);
    expect(client.trigger.screen).toEqual({
      transition: "long_session",
      app: "Cursor",
      dwell_min: 45,
    });
  });
});
