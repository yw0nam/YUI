/** The news timing port wired to noticing settings, the record delete, counts and the front window. */

import { describe, expect, it, vi } from "vitest";
import type { SignalGroup } from "../../../contract";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import { type WireNewsDeps, wireNews } from "./wire-news";

const T0 = new Date(2026, 11, 24, 12, 0).getTime();
const OCC = T0 - 60_000;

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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** One macrotask turn, for asserting that nothing happened. */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const GROUP: SignalGroup = {
  envelope: {
    source: "mail",
    event_type: "mail_received",
    delivery: "batched",
    event_id: "m1",
    occurred_at: OCC,
    label: "invoice",
  },
  items: [{ id: 1 }],
};

function setup(over: Partial<WireNewsDeps> = {}) {
  const notices = store<NoticingSettings>({
    enabled: true,
    paused: false,
    sendConversation: false,
    sendWindowImage: false,
    provider: "google",
    address: { google: "", alibaba: "" },
    accepted: { google: true, alibaba: false },
  });
  let health: DecisionHealth = { kind: "ok" };
  const healthStore = {
    get: () => health,
    set: vi.fn((next: DecisionHealth) => {
      health = next;
    }),
  };
  const decide = vi.fn(
    async (
      _input: DecisionDecideInput,
      _signal?: AbortSignal,
    ): Promise<DecisionAnswer | DecisionFailure> => ({
      probabilities: { now: 0.8 },
      inputTokens: 1,
    }),
  );
  const counts = {
    record: vi.fn(async () => {}),
    count: vi.fn(async () => 0),
    clear: vi.fn(),
  };
  const disposers: Array<() => void> = [];
  const deps: WireNewsDeps = {
    decide,
    health: healthStore,
    noticingSettings: notices,
    excludedAppsSettings: { includes: () => false },
    takesOver: () => {
      const s = notices.get();
      return s.enabled && !s.paused && s.accepted[s.provider];
    },
    getConversation: () => undefined,
    counts,
    getWindow: () => ({ app: "VS Code", title: "refund.ts" }),
    now: () => T0,
    register: (dispose) => disposers.push(dispose),
    ...over,
  };
  const port = wireNews(deps);
  return {
    port,
    notices,
    decide,
    counts,
    healthStore,
    dispose: () => {
      for (const dispose of disposers.splice(0)) dispose();
    },
  };
}

describe("wireNews", () => {
  it("aborts an answer when noticing pauses and clears the counts only when it turns off", async () => {
    const answer = deferred<DecisionAnswer>();
    let signal: AbortSignal | undefined;
    const promote = vi.fn();
    const h = setup({
      decide: vi.fn(async (_input: DecisionDecideInput, s?: AbortSignal) => {
        signal = s;
        return answer.promise;
      }),
    });
    h.port.bindPromote(promote);
    h.port.onGroup(GROUP);
    await vi.waitFor(() => expect(signal).toBeDefined());
    expect(signal?.aborted).toBe(false);

    h.notices.set({ ...h.notices.get(), paused: true });
    expect(signal?.aborted).toBe(true);
    expect(h.counts.clear).not.toHaveBeenCalled();

    h.notices.set({ ...h.notices.get(), enabled: false });
    expect(h.counts.clear).toHaveBeenCalledOnce();
    answer.resolve({ probabilities: { now: 0.9 }, inputTokens: 1 });
    await tick();
    expect(promote).not.toHaveBeenCalled();
    h.dispose();
  });

  it("aborts an answer when the conversation switch turns off", async () => {
    const signals: AbortSignal[] = [];
    let on = true;
    const h = setup({
      getConversation: () => (on ? ["user: hi"] : undefined),
      decide: vi.fn((_input: DecisionDecideInput, signal?: AbortSignal) => {
        signals.push(signal!);
        return new Promise<DecisionAnswer>(() => {});
      }),
    });
    h.notices.set({ ...h.notices.get(), sendConversation: true });
    h.port.onGroup(GROUP);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(signals[0]!.aborted).toBe(false);

    on = false;
    h.notices.set({ ...h.notices.get(), sendConversation: false });
    await vi.waitFor(() => expect(signals[0]!.aborted).toBe(true));
    h.dispose();
  });

  it("aborts and forgets with the record delete and clears the counts", async () => {
    const answer = deferred<DecisionAnswer>();
    let signal: AbortSignal | undefined;
    const promote = vi.fn();
    const h = setup({
      decide: vi.fn(async (_input: DecisionDecideInput, s?: AbortSignal) => {
        signal = s;
        return answer.promise;
      }),
    });
    h.port.bindPromote(promote);
    h.port.onGroup(GROUP);
    await vi.waitFor(() => expect(signal).toBeDefined());

    h.port.activityDeleted();
    expect(signal?.aborted).toBe(true);
    expect(h.counts.clear).toHaveBeenCalledOnce();
    answer.resolve({ probabilities: { now: 0.9 }, inputTokens: 1 });
    await tick();
    expect(promote).not.toHaveBeenCalled();
    h.dispose();
  });

  it("promotes through the bound promote and loses promotion when noticing pauses or no longer may ask", async () => {
    const promote = vi.fn();
    const unpromote = vi.fn();
    const h = setup();
    h.port.bindPromote(promote);
    h.port.bindUnpromote(unpromote);
    h.port.onGroup(GROUP);
    await vi.waitFor(() => expect(promote).toHaveBeenCalledWith("m1", OCC));
    expect(unpromote).not.toHaveBeenCalled();

    h.healthStore.set({ kind: "refused" });
    h.port.conditionsChanged();
    expect(unpromote).toHaveBeenCalledTimes(1);

    h.healthStore.set({ kind: "ok" });
    h.notices.set({ ...h.notices.get(), paused: true });
    expect(unpromote).toHaveBeenCalledTimes(2);
    h.dispose();
  });

  it("tracks the front window from OS ticks for window_now", async () => {
    const handlers = new Set<(e: { payload: OsEventPayload }) => void>();
    const listen: OsEventListen = vi.fn(async (_event, handler) => {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    });
    const h = setup({ getWindow: undefined, listen });
    await vi.waitFor(() => expect(handlers.size).toBe(1));
    for (const handler of handlers) {
      handler({
        payload: {
          event_name: "os_idle_tick",
          ts: T0,
          data: { frontmost_app: "Chrome", frontmost_title: "News" },
        },
      });
    }
    h.port.onGroup(GROUP);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());

    const state = h.decide.mock.calls[0]![0].state as { window_now?: unknown };
    expect(state.window_now).toEqual({ app: "Chrome", title: "News" });
    h.dispose();
  });
});
