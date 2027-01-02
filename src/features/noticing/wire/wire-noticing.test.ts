/** wire-noticing.test.ts — main's activity configure calls and the decision client's fetch selection. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SignalGroup } from "../../../contract";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { ActivityClient, ActivityEntry } from "../../../io/activity/activity-client";
import type { DecisionClient } from "../../../io/decision/decision-client";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import type { SpeakingReasonsSettings } from "../../../settings/noticing/speaking-reasons-settings";
import { type WireNoticingDeps, wireNoticing } from "./wire-noticing";

const T0 = new Date(2026, 11, 23, 15, 30).getTime();
const OFF = { on: false, failed: false, paused: false, opened_new: false, titles_readable: true };
const NEWS_GROUP: SignalGroup = {
  envelope: {
    source: "mail",
    event_type: "mail_received",
    delivery: "batched",
    event_id: "m1",
    occurred_at: T0 - 60_000,
    label: "invoice",
  },
  items: [{ id: 1 }],
};

function store<T>(initial: T) {
  let value = initial;
  const subscribers = new Set<(value: T) => void>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      for (const cb of [...subscribers]) cb(value);
    },
    subscribe(cb: (value: T) => void) {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
  };
}

/** One macrotask turn, for asserting that nothing happened. */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Starts a settle moment on the A window at the current clock. */
function poke(h: ReturnType<typeof setup>): void {
  const at = h.now;
  h.now = at - 30_000;
  h.tick("A", "Doc", 200_000);
  h.now = at - 20_000;
  h.tick("A", "Doc");
  h.now = at;
  h.tick("A", "Doc");
}

function setup(
  over: Partial<WireNoticingDeps> & {
    noticing?: Partial<NoticingSettings>;
    excluded?: string[];
    recent?: ActivityEntry[];
  } = {},
) {
  const noticing = store<NoticingSettings>({
    enabled: false,
    paused: false,
    sendConversation: false,
    sendWindowImage: false,
    provider: "google",
    address: { google: "", alibaba: "" },
    accepted: { google: false, alibaba: false },
    ...over.noticing,
  });
  const keys = store({ google: "key-1", alibaba: "" });
  let health: DecisionHealth = { kind: "ok" };
  const healthListeners = new Set<(value: DecisionHealth) => void>();
  const healthStore = {
    get: () => health,
    set: vi.fn((next: DecisionHealth) => {
      health = next;
      for (const cb of [...healthListeners]) cb(health);
    }),
    subscribe: (cb: (value: DecisionHealth) => void) => {
      healthListeners.add(cb);
      return () => {
        healthListeners.delete(cb);
      };
    },
  };
  const reasons = store<SpeakingReasonsSettings>({
    entries: [
      {
        id: "stuck",
        label: "Stuck",
        applies: "The same error comes back.",
        skips: "You compare two files.",
        does: "",
        timing: "now",
        readiness: "normal",
        enabled: true,
      },
    ],
  });
  const excluded = store<string[]>(over.excluded ?? []);
  const excludedApps = {
    get: excluded.get,
    includes: (app: string | null | undefined) =>
      typeof app === "string" &&
      excluded.get().some((name) => name.toLowerCase() === app.toLowerCase()),
    subscribe: excluded.subscribe,
  };
  let deletedListener: (() => void) | undefined;
  const activity = {
    status: vi.fn(async () => OFF),
    configure: vi.fn(async () => OFF),
    recent: vi.fn(async () => over.recent ?? []),
    similar: vi.fn(async () => []),
    facts: vi.fn(async () => ({ worked_minutes: 0, days_seen: 0 })),
    search: vi.fn(async () => []),
    deleteSince: vi.fn(async () => {}),
    deleteAll: vi.fn(async () => {}),
    onStatus: () => () => {},
    onDeleted: vi.fn((listener: () => void) => {
      deletedListener = listener;
      return () => {
        deletedListener = undefined;
      };
    }),
  } satisfies ActivityClient;
  const disposers: Array<() => void> = [];
  const tickHandlers = new Set<(e: { payload: OsEventPayload }) => void>();
  const listen: OsEventListen =
    over.listen ??
    (async (_event, handler) => {
      tickHandlers.add(handler);
      return () => {
        tickHandlers.delete(handler);
      };
    });
  let clock = T0;
  let connected = true;
  const agentListeners = new Set<() => void>();
  const deps: WireNoticingDeps = {
    bus: { push: vi.fn(() => true) },
    canStart: () => true,
    withdrawWaiting: vi.fn(),
    settings: {
      noticingSettings: noticing,
      decisionKeySettings: keys,
      decisionHealthSettings: healthStore,
      speakingReasonsSettings: {
        get: reasons.get,
        subscribe: reasons.subscribe,
        spend: vi.fn((id: string) => {
          reasons.set({
            ...reasons.get(),
            entries: reasons.get().entries.filter((r) => r.id !== id),
          });
        }),
      },
      excludedAppsSettings: excludedApps,
      presenceSettings: { get: () => ({ value: 180_000 }) },
      noticingTimingSettings: {
        get: () => ({
          picture_interval_ms: 0,
          settle_ms: 0,
          away_ms: 0,
          break_wait_ms: 0,
          response_timeout_ms: 0,
        }),
      },
    },
    threads: null,
    chatHistory: { entriesAfterLastBoundary: () => [] },
    getConversationName: () => "Yui",
    getCardText: () => ({ system: "card", postHistory: "" }),
    isMain: true,
    activity,
    screenCapturer: {
      capture: vi.fn(async () => ({
        ok: false as const,
        reason: "window_capture_failed" as const,
      })),
    },
    agentConnected: () => connected,
    subscribeAgentConnected: (cb) => {
      agentListeners.add(cb);
      return () => {
        agentListeners.delete(cb);
      };
    },
    selectFetch: async () => undefined,
    listen,
    now: () => clock,
    lull: { isInLull: () => false, subscribe: () => () => {} },
    register: (dispose) => disposers.push(dispose),
    ...over,
  };
  const wired = wireNoticing(deps);
  return {
    ...wired,
    deps,
    tick: (app = "A", title = "Doc", idle = 500) => {
      const ts = clock;
      for (const cb of [...tickHandlers]) {
        cb({
          payload: {
            event_name: "os_idle_tick",
            ts,
            data: { os_idle_ms: idle, frontmost_app: app, frontmost_title: title },
          },
        });
      }
    },
    get now() {
      return clock;
    },
    set now(value: number) {
      clock = value;
    },
    activity,
    noticing,
    keys,
    health: healthStore,
    reasons,
    excluded,
    setAgentConnected: (next: boolean) => {
      connected = next;
      for (const cb of [...agentListeners]) cb();
    },
    emitDeleted: () => deletedListener?.(),
    dispose: () => {
      for (const dispose of disposers.splice(0)) dispose();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});
beforeEach(() => {
  vi.useRealTimers();
});

describe("wireNoticing", () => {
  it("main configures the activity record at boot and on each switch, pause and excluded-app change, and other windows never do", async () => {
    const main = setup({ isMain: true });
    await vi.waitFor(() =>
      expect(main.activity.configure).toHaveBeenLastCalledWith({
        enabled: false,
        paused: false,
        excluded: [],
      }),
    );
    expect(main.activity.configure).toHaveBeenCalledTimes(1);

    main.noticing.set({ ...main.noticing.get(), enabled: true });
    await vi.waitFor(() =>
      expect(main.activity.configure).toHaveBeenLastCalledWith({
        enabled: true,
        paused: false,
        excluded: [],
      }),
    );
    main.noticing.set({ ...main.noticing.get(), paused: true });
    await vi.waitFor(() =>
      expect(main.activity.configure).toHaveBeenLastCalledWith({
        enabled: true,
        paused: true,
        excluded: [],
      }),
    );
    main.excluded.set(["Slack"]);
    await vi.waitFor(() =>
      expect(main.activity.configure).toHaveBeenLastCalledWith({
        enabled: true,
        paused: true,
        excluded: ["Slack"],
      }),
    );

    const calls = main.activity.configure.mock.calls.length;
    main.noticing.set({ ...main.noticing.get(), provider: "alibaba" });
    await tick();
    expect(main.activity.configure).toHaveBeenCalledTimes(calls);

    const other = setup({ isMain: false });
    other.noticing.set({ ...other.noticing.get(), enabled: true });
    other.excluded.set(["Slack"]);
    await tick();
    expect(other.activity.configure).not.toHaveBeenCalled();
    main.dispose();
    other.dispose();
  });

  it("asks the decision client built with selectFetch and the store's connection", async () => {
    const fakeFetch = vi.fn() as unknown as typeof fetch;
    const decide = vi.fn(async () => ({ kind: "refused" as const }));
    const createDecisionClient = vi.fn(
      (_connection: unknown, _deps: unknown): Pick<DecisionClient, "decide"> => ({
        decide: decide as DecisionClient["decide"],
      }),
    );
    const h = setup({
      noticing: { enabled: true, accepted: { google: true, alibaba: false } },
      recent: [{ ts: T0, type: "app_change", app: "A", title: "Doc" }],
      selectFetch: async () => fakeFetch,
      createDecisionClient,
    });

    poke(h);
    await vi.waitFor(() => expect(h.health.set).toHaveBeenCalledWith({ kind: "refused" }));

    expect(createDecisionClient).toHaveBeenCalledWith(
      { provider: "google", address: "", key: "key-1" },
      { fetch: fakeFetch, logger: undefined, timeoutMs: 8_000 },
    );
    expect(decide).toHaveBeenCalledOnce();
    h.dispose();
  });

  it("changes the connection only when the current provider's address or key changes", async () => {
    const signals: AbortSignal[] = [];
    const decide = vi.fn((_input: unknown, signal?: AbortSignal) => {
      signals.push(signal!);
      return new Promise(() => {});
    });
    const createDecisionClient = vi.fn(
      () => ({ decide }) as unknown as Pick<DecisionClient, "decide">,
    );
    const h = setup({
      noticing: { enabled: true, accepted: { google: true, alibaba: false } },
      recent: [{ ts: T0, type: "app_change", app: "A", title: "Doc" }],
      createDecisionClient,
    });
    poke(h);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(decide).toHaveBeenCalledOnce();

    h.keys.set({ google: "key-1", alibaba: "other-key" });
    await tick();
    expect(signals[0]!.aborted).toBe(false);

    h.keys.set({ google: "key-2", alibaba: "other-key" });
    await vi.waitFor(() => expect(signals[0]!.aborted).toBe(true));
    h.dispose();
  });

  it("aborts the news request in flight when the connection changes", async () => {
    const signals: AbortSignal[] = [];
    const decide = vi.fn((_input: unknown, signal?: AbortSignal) => {
      signals.push(signal!);
      return new Promise(() => {});
    });
    const createDecisionClient = vi.fn(
      () => ({ decide }) as unknown as Pick<DecisionClient, "decide">,
    );
    const h = setup({
      noticing: { enabled: true, accepted: { google: true, alibaba: false } },
      createDecisionClient,
    });
    h.source.newsTiming.onGroup(NEWS_GROUP);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(signals[0]!.aborted).toBe(false);

    h.keys.set({ google: "key-2", alibaba: "" });
    await vi.waitFor(() => expect(signals[0]!.aborted).toBe(true));
    h.dispose();
  });

  it.each([
    [
      "the decision health stops asking",
      (h: ReturnType<typeof setup>) => h.health.set({ kind: "refused" }),
    ],
    [
      "no enabled speaking reason is left",
      (h: ReturnType<typeof setup>) => h.reasons.set({ entries: [] }),
    ],
    ["her agent disconnects", (h: ReturnType<typeof setup>) => h.setAgentConnected(false)],
  ])("drops promotion when %s", (_name, change) => {
    const unpromote = vi.fn();
    const h = setup({ noticing: { enabled: true, accepted: { google: true, alibaba: false } } });
    h.source.newsTiming.bindUnpromote(unpromote);
    change(h);
    expect(unpromote).toHaveBeenCalledOnce();
    h.dispose();
  });

  it("subscribes to the record's delete event and clears the source", async () => {
    const signals: AbortSignal[] = [];
    const decide = vi.fn((_input: unknown, signal?: AbortSignal) => {
      signals.push(signal!);
      return new Promise(() => {});
    });
    const createDecisionClient = vi.fn(
      () => ({ decide }) as unknown as Pick<DecisionClient, "decide">,
    );
    const h = setup({
      noticing: { enabled: true, accepted: { google: true, alibaba: false } },
      recent: [{ ts: T0, type: "app_change", app: "A", title: "Doc" }],
      createDecisionClient,
    });
    expect(h.activity.onDeleted).toHaveBeenCalledOnce();
    poke(h);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(decide).toHaveBeenCalledOnce();

    h.emitDeleted();
    await vi.waitFor(() => expect(signals[0]!.aborted).toBe(true));
    const withdrawn = vi.mocked(h.deps.withdrawWaiting).mock.calls[0]?.[0];
    const waiting = (source: BusEnvelope["source"], event_name: string): BusEnvelope => ({
      source,
      event_name,
      ts: T0,
    });
    expect(withdrawn?.(waiting("noticing", "proactive.noticed"))).toBe(true);
    expect(withdrawn?.(waiting("timer_scheduler", "schedule.lunch"))).toBe(false);
    h.dispose();
  });

  it("sends the last 10 chat lines when conversation is on and leaves the key out when off", async () => {
    const decide = vi.fn(async (_input: unknown) => ({ kind: "refused" as const }));
    const createDecisionClient = vi.fn(
      () => ({ decide }) as unknown as Pick<DecisionClient, "decide">,
    );
    const history = Array.from({ length: 12 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      text: i === 11 ? "x".repeat(600) : `m${i}`,
      ts: T0 + i,
    }));
    const base = {
      recent: [{ ts: T0, type: "app_change" as const, app: "A", title: "Doc" }],
      createDecisionClient,
      chatHistory: { entriesAfterLastBoundary: () => history },
      getConversationName: () => "Yui",
    };
    const on = setup({
      ...base,
      noticing: {
        enabled: true,
        accepted: { google: true, alibaba: false },
        sendConversation: true,
      },
    });
    poke(on);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());
    const state = (decide.mock.calls[0]![0] as { state: Record<string, unknown> }).state;
    expect(state.recent_conversation).toEqual([
      "user: m2",
      "Yui: m3",
      "user: m4",
      "Yui: m5",
      "user: m6",
      "Yui: m7",
      "user: m8",
      "Yui: m9",
      "user: m10",
      `Yui: ${"x".repeat(500)}`,
    ]);
    on.dispose();

    const off = setup({
      ...base,
      noticing: {
        enabled: true,
        accepted: { google: true, alibaba: false },
        sendConversation: false,
      },
    });
    poke(off);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    const offState = (decide.mock.calls[1]![0] as { state: Record<string, unknown> }).state;
    expect(offState).not.toHaveProperty("recent_conversation");
    off.dispose();
  });

  it("aborts a decision request when the conversation switch turns off", async () => {
    const signals: AbortSignal[] = [];
    const decide = vi.fn((_input: unknown, signal?: AbortSignal) => {
      signals.push(signal!);
      return new Promise(() => {});
    });
    const createDecisionClient = vi.fn(
      () => ({ decide }) as unknown as Pick<DecisionClient, "decide">,
    );
    const h = setup({
      noticing: {
        enabled: true,
        accepted: { google: true, alibaba: false },
        sendConversation: true,
      },
      recent: [{ ts: T0, type: "app_change", app: "A", title: "Doc" }],
      createDecisionClient,
      chatHistory: {
        entriesAfterLastBoundary: () => [{ role: "user" as const, text: "hi", ts: T0 }],
      },
      getConversationName: () => "Yui",
    });
    poke(h);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(signals[0]!.aborted).toBe(false);

    h.noticing.set({ ...h.noticing.get(), sendConversation: false });
    await vi.waitFor(() => expect(signals[0]!.aborted).toBe(true));
    h.dispose();
  });

  it("leaves waiting Threads with an unsent signal group out of missed", async () => {
    const decide = vi.fn(async (_input: unknown) => ({ kind: "refused" as const }));
    const createDecisionClient = vi.fn(
      () => ({ decide }) as unknown as Pick<DecisionClient, "decide">,
    );
    const h = setup({
      noticing: { enabled: true, accepted: { google: true, alibaba: false } },
      recent: [{ ts: T0, type: "app_change", app: "A", title: "Doc" }],
      createDecisionClient,
      threads: {
        threads: () => [
          {
            id: "t1",
            title: "Thread one",
            source: "mail",
            state: "input-required" as const,
            entries: [],
            created_at: T0,
            updated_at: 100,
            entry_count: 0,
          },
          {
            id: "t2",
            title: "Thread two",
            source: "mail",
            state: "input-required" as const,
            entries: [],
            created_at: T0,
            updated_at: 200,
            entry_count: 0,
          },
        ],
      },
      signalsBuffered: () => [
        {
          envelope: { event_id: "thread:t2" } as never,
          items: [],
        },
      ],
    });
    h.reasons.set({
      entries: [
        {
          id: "missed",
          label: "Missed",
          applies: "Something waited.",
          skips: "",
          does: "",
          timing: "now",
          readiness: "normal",
          enabled: true,
        },
      ],
    });

    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());

    const state = (decide.mock.calls[0]![0] as { state: Record<string, unknown> }).state;
    expect(state.waiting_threads).toEqual(["Thread one"]);
    h.dispose();
  });

  it("withdraws waiting noticed turns when noticing pauses, turns off, or excludes their app", async () => {
    const h = setup({
      noticing: { enabled: true, accepted: { google: true, alibaba: false } },
      excluded: [],
    });
    const matches = (): ((env: BusEnvelope) => boolean) | undefined =>
      vi.mocked(h.deps.withdrawWaiting).mock.calls.at(-1)?.[0];
    const env = (app: string, earlier?: string): BusEnvelope => ({
      source: "noticing",
      event_name: "proactive.noticed",
      ts: T0,
      payload: {
        reason: "stuck",
        window: { app, title: "Doc" },
        ...(earlier ? { earlier: { app: earlier, title: "Old", day: "2026-12-20" } } : {}),
      },
    });

    h.noticing.set({ ...h.noticing.get(), paused: true });
    expect(matches()?.(env("A"))).toBe(true);

    h.noticing.set({ ...h.noticing.get(), paused: false, enabled: false });
    expect(matches()?.(env("A"))).toBe(true);

    h.noticing.set({ ...h.noticing.get(), enabled: true });
    h.excluded.set(["Slack"]);
    expect(matches()?.(env("Slack"))).toBe(true);
    expect(matches()?.(env("A"))).toBe(false);
    expect(matches()?.(env("A", "Slack"))).toBe(true);
    expect(matches()?.(env("A", "Notes"))).toBe(false);
    h.dispose();
  });
});
