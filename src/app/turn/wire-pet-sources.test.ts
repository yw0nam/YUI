// @vitest-environment jsdom
/** A signal from its inbox to its chip, through the real turn core and pet sources: when the chip leaves. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { OsEventListen } from "../../io/window/tauri-listen";

// The fake Tauri channel the sources subscribe to.
const channel = vi.hoisted(() => {
  const handlers = new Map<string, Set<(e: { payload: unknown }) => void>>();
  return {
    handlers,
    listen: async (event: string, handler: (e: { payload: unknown }) => void) => {
      const own = handlers.get(event) ?? new Set();
      handlers.set(event, own.add(handler));
      return () => own.delete(handler);
    },
    emit: (event: string, payload: unknown): void => {
      for (const handler of handlers.get(event) ?? []) handler({ payload });
    },
  };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock("../../io/window/tauri-listen", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../io/window/tauri-listen")>();
  const listen = channel.listen as unknown as OsEventListen;
  return {
    ...actual,
    resolveTauriListen: async () => listen,
    // The real subscribeOsEvent closes over the real resolver, so inject the fake listen directly.
    subscribeOsEvent: (params: Parameters<typeof actual.subscribeOsEvent>[0]) =>
      actual.subscribeOsEvent({ ...params, listen }),
  };
});
vi.mock("../../io/voice/tts/audio-player", () => ({
  // A clip that starts and is still playing when the test ends.
  createWebAudioSink: vi.fn<typeof import("../../io/voice/tts/audio-player").createWebAudioSink>(
    () => ({
      play: (_wav, _onAmplitude, onStart) => {
        onStart?.(1_000);
        return new Promise<void>(() => {});
      },
      stop: () => {},
    }),
  ),
}));
vi.mock("../../io/voice/stt-vad", () => ({
  createSttVad: vi.fn<typeof import("../../io/voice/stt-vad").createSttVad>(() => ({
    start: async () => {},
    stop: () => {},
    dispose: async () => {},
  })),
}));

import { setLocale } from "../../ui/i18n";
import { closePetWindows, type Outcome, petWindow } from "./test-helpers";

beforeEach(() => {
  channel.handlers.clear();
  setLocale("en");
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 15, 10, 0));
});

afterEach(closePetWindows);

async function open(silent?: () => Outcome | Promise<Outcome>) {
  const w = await petWindow(silent);
  w.settings.agentNotifySettings.setEnabled(true);
  const settle = (ms = 1_000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
  await settle(0);
  // The user is at the computer.
  channel.emit("os_event", { event_name: "os_idle_tick", ts: 0, data: { os_idle_ms: 500 } });
  return {
    ...w,
    settle,
    /** The CI result reaches the window, the same state each time; `requested` marks it as a reminder the user asked for. */
    signal({ requested = false } = {}): void {
      const envelope = {
        source: "github",
        event_type: "ci.failed",
        delivery: "urgent",
        event_id: "run-1",
        occurred_at: 1_781_485_200_000,
        ...(requested ? { interruption_level: "time-sensitive" } : {}),
      };
      channel.emit("signals-inbox", { signals: [{ run: 1 }], ts: Date.now(), envelope });
    },
    /** The sources of the chips on the screen, a leaving one counted until it has faded. */
    chips: () =>
      [...w.mount.querySelectorAll(".yui-sigchips:not([hidden]) .yui-sigchip__src")].map(
        (el) => el.textContent,
      ),
  };
}

it("drops the chip when her line about its state begins, before the turn is recorded, and shows none for that state again after the line was cut", async () => {
  const w = await open();

  w.signal();
  const arrived = w.chips();
  await w.settle();
  const speaking = w.chips();
  w.stopTurn();
  w.signal();

  expect([arrived, speaking, w.chips()]).toEqual([["github"], [], []]);
});

it.each([
  ["drops the chip of a requested reminder", true, []],
  ["keeps the chip of another signal, whose reply the marked line is not", false, ["github"]],
])("a line marked time sensitive under the turn over WebSocket %s", async (_name, requested, left) => {
  const w = await open(() => new Promise<Outcome>(() => {}));

  w.signal({ requested });
  await w.settle();
  w.push("onRender", {
    type: "render",
    turn_id: w.turnIds[0],
    source: "agent",
    segments: [{ speech: "[TIME_SENSITIVE] It is 3. Time for the call." }],
  });
  await w.settle();

  expect([w.synthesised.length > 0, w.chips()]).toEqual([true, left]);
});

it("keeps the chip while its turn is silent, a reminder's line of another turn included", async () => {
  const w = await open(() => new Promise<Outcome>(() => {}));

  w.signal();
  await w.settle();
  w.push("onRender", {
    type: "render",
    turn_id: "r1",
    source: "agent",
    segments: [{ speech: "[TIME_SENSITIVE] It is 3. Time for the call." }],
  });
  await w.settle();

  expect([w.told.length, w.synthesised.length > 0, w.chips()]).toEqual([1, true, ["github"]]);
});

/** Noticing on with a model that judges every batched group "now", and a mail that arrives while the user types. */
async function mailJudgedNow(silent?: () => Outcome | Promise<Outcome>) {
  const w = await petWindow(silent);
  w.settings.agentNotifySettings.setEnabled(true);
  w.settings.scheduleSettings.setEnabled(false);
  w.settings.proactiveSettings.setEnabled(false);
  w.settings.noticingSettings.setKey("google", "key-1");
  w.settings.noticingSettings.setAccepted("google", true);
  w.settings.noticingSettings.setEnabled(true);
  await vi.advanceTimersByTimeAsync(0);
  const baseFetch = globalThis.fetch;
  const asked = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("generativelanguage.googleapis.com")) {
        asked();
        return Response.json({
          answers: { now: { type: "noul", noul: 0.9 } },
          usage: { total_input_tokens: 5 },
        });
      }
      return baseFetch(input, init);
    }),
  );
  const envelope = {
    source: "mail",
    event_type: "mail_received",
    delivery: "batched",
    event_id: "m1",
    occurred_at: 1_781_485_200_000,
    label: "invoice",
  };
  const group = { envelope, items: [{ id: 1 }] };
  // Typing: a present tick keeps the lull shut.
  const type = (): void =>
    channel.emit("os_event", { event_name: "os_idle_tick", ts: 0, data: { os_idle_ms: 500 } });
  type();
  return {
    ...w,
    asked,
    group,
    type,
    arrive: () => channel.emit("signals-inbox", { signals: group.items, ts: Date.now(), envelope }),
  };
}

it("leaves a batched group the model judges now as a turn while the user types", async () => {
  const w = await mailJudgedNow();

  w.arrive();

  await vi.waitFor(() => expect(w.told).toHaveLength(1));
  expect(w.told[0]?.payload).toEqual({ signals: [w.group] });
  expect(w.signalsSource.peek()).toEqual([]);
});

it.each([
  ["goes when that turn ends", false, []],
  ["waits for a lull once noticing pauses", true, ["m1"]],
])("news judged now behind a running turn %s", async (_name, paused, waiting) => {
  let endFirst!: (outcome: Outcome) => void;
  const first = new Promise<Outcome>((resolve) => {
    endFirst = resolve;
  });
  let calls = 0;
  const w = await mailJudgedNow(() => (calls++ === 0 ? first : "ok"));
  channel.emit("signals-inbox", {
    signals: [{ run: 1 }],
    ts: Date.now(),
    envelope: {
      source: "github",
      event_type: "ci.failed",
      delivery: "urgent",
      event_id: "run-1",
      occurred_at: 1_781_485_200_000,
    },
  });
  await vi.waitFor(() => expect(w.told).toHaveLength(1));

  w.arrive();
  await vi.waitFor(() => expect(w.asked).toHaveBeenCalledOnce());
  await vi.advanceTimersByTimeAsync(0);
  w.settings.noticingSettings.setPaused(paused);
  endFirst("ok");
  for (let i = 0; i < 5; i++) {
    await vi.advanceTimersByTimeAsync(1_000);
    w.type();
  }

  expect(w.signalsSource.peek().map((group) => group.envelope.event_id)).toEqual(waiting);
});
