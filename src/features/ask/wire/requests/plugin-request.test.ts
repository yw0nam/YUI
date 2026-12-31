// @vitest-environment jsdom
/** plugin-request.test.ts — a Plugin request in the Ask window: one Allow, its outcome on the card, and the decision its own Ask window sends. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BridgeTransport } from "../../../../io/bridge/core/bridge-core";
import type {
  PluginDecision,
  PluginRequest,
  PluginRequestDecision,
} from "../../../../io/chat/tools/run/plugin-request-frame";
import type {
  AskWindowAnswer,
  AskWindowFrame,
} from "../../../../io/chat/tools/run/settings-request-frame";
import { setLocale } from "../../../../ui/i18n";
import { createAskBridge } from "../../io/bridge/ask-bridge";
import { createAskWindowView } from "../../ui/window/ask-window-view";
import { linkAskPage } from "../page/link-ask-page";
import { wirePetAskWindow } from "../window/wire-pet-ask-window";
import { buildAskCard, SCREENSHOT } from "./ask-test-helpers";
import { createPluginRequest } from "./plugin-request";

const GITHUB: PluginRequest = {
  kind: "add",
  expected_generation: null,
  plugin: {
    id: "github-prs",
    description: "Watches pull requests on your GitHub repositories.",
    servers: [{ name: "github", command: "node server.mjs", was: null }],
    files: [{ path: "server.mjs", bytes: 3200 }],
    env: [],
    secrets: [{ name: "GITHUB_TOKEN", saved: false }],
    skills: [],
  },
};

const decision = (
  request_id: string,
  rest: Partial<PluginRequestDecision> = { allow: true, secrets: { GITHUB_TOKEN: "ghp_1" } },
): PluginRequestDecision => ({ type: "plugin_request", request_id, allow: false, ...rest });

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  setLocale("en");
  document.body.innerHTML = "";
});
afterEach(() => vi.useRealTimers());

/** The id of the Plugin request at `index` among the open frames. */
function idAt(frames: AskWindowFrame[], index = 0): string {
  const frame = frames[index];
  return frame?.type === "plugin_request" ? frame.request_id : "";
}

/** Each open frame's phase and reason, as the Plugin request card draws them. */
const phases = (frames: AskWindowFrame[]) =>
  frames.map((frame) => (frame.type === "plugin_request" ? [frame.phase, frame.reason] : []));

it.each([
  [{ GITHUB_TOKEN: "ghp_1" }],
  [{ GITHUB_TOKEN: "ghp_1", OTHER: "x" }],
])("resolves an Allow with %j to the declared secret, keeps the card busy, and shows it done for 1.2 s on success", async (secrets) => {
  const w = buildAskCard();
  const result = w.plug(GITHUB);
  expect(w.answer(decision(idAt(w.frames()), { allow: true, secrets }))).toBe(true);
  await vi.waitFor(() => expect(result.value).toEqual({ secrets: { GITHUB_TOKEN: "ghp_1" } }));
  const head = w.frames()[0];
  expect([head?.type, head && "phase" in head ? head.phase : undefined, head?.expires_at]).toEqual([
    "plugin_request",
    "busy",
    undefined,
  ]);
  result.settle?.({ ok: true });
  expect(phases(w.frames())).toEqual([["done", undefined]]);
  vi.advanceTimersByTime(1_199);
  expect(w.frames().length).toBe(1);
  vi.advanceTimersByTime(1);
  expect(w.frames()).toEqual([]);
  w.dispose();
});

it("resolves Deny to denied and closes the card", async () => {
  const w = buildAskCard();
  const result = w.plug(GITHUB);
  w.answer(decision(idAt(w.frames()), { allow: false, secrets: { GITHUB_TOKEN: "ghp_1" } }));
  await vi.waitFor(() => expect(result.value).toBe("denied"));
  expect(w.frames()).toEqual([]);
  w.dispose();
});

it("resolves no answer after 60 s, shows the card expired for 2.2 s, then removes it", async () => {
  const w = buildAskCard();
  const result = w.plug(GITHUB);
  vi.advanceTimersByTime(59_999);
  expect([result.value, w.frames().length]).toEqual([undefined, 1]);
  vi.advanceTimersByTime(1);
  expect(phases(w.frames())).toEqual([["expired", undefined]]);
  vi.advanceTimersByTime(2_199);
  expect(w.frames().length).toBe(1);
  vi.advanceTimersByTime(1);
  expect(w.frames()).toEqual([]);
  await vi.waitFor(() => expect(result.value).toBe("no answer"));
  w.dispose();
});

it("turns expired in its own place, so no published queue lacks the card", () => {
  const w = buildAskCard();
  w.plug(GITHUB);
  w.push({
    type: "ask",
    ask: {
      ask_id: "p1",
      questions: [{ id: "q1", prompt: "Run p1?", choices: [], text: true }],
    },
  });
  vi.advanceTimersByTime(60_000);
  expect(w.setAsks.mock.calls.map(([frames]) => phases(frames))).toEqual([
    [[undefined, undefined]],
    [[undefined, undefined], []],
    [["expired", undefined], []],
  ]);
  w.dispose();
});

it.each([
  [
    "a WebSocket Ask",
    (w: ReturnType<typeof buildAskCard>) =>
      w.push({
        type: "ask",
        ask: {
          ask_id: "p1",
          questions: [{ id: "q1", prompt: "Run p1?", choices: [], text: true }],
        },
      }),
  ],
  ["a Settings request", (w: ReturnType<typeof buildAskCard>) => void w.request([SCREENSHOT])],
  ["another Plugin request", (w: ReturnType<typeof buildAskCard>) => void w.plug(GITHUB)],
])("queues behind %s and takes its own decision while that card stays open", async (_, ahead) => {
  const w = buildAskCard();
  ahead(w);
  const result = w.plug(GITHUB);
  expect(w.answer(decision(idAt(w.frames(), 1), { allow: false }))).toBe(true);
  await vi.waitFor(() => expect(result.value).toBe("denied"));
  expect(w.frames().length).toBe(1);
  w.dispose();
});

it("refuses an answer once the deadline has passed, though the card has not left yet", async () => {
  const w = buildAskCard();
  const result = w.plug(GITHUB);
  const id = idAt(w.frames());
  vi.setSystemTime(60_000);
  expect(w.answer(decision(id))).toBe(false);
  await Promise.resolve();
  expect([result.value, w.frames().length]).toEqual([undefined, 1]);
  w.dispose();
});

it("refuses a second answer to a busy card", async () => {
  const w = buildAskCard();
  const result = w.plug(GITHUB);
  const id = idAt(w.frames());
  w.answer(decision(id));
  await vi.waitFor(() => expect(result.value).toEqual({ secrets: { GITHUB_TOKEN: "ghp_1" } }));
  expect(w.answer(decision(id, { allow: false }))).toBe(false);
  const head = w.frames()[0];
  expect(head && "phase" in head ? head.phase : undefined).toBe("busy");
  w.dispose();
});

it.each([
  [{ allow: "yes" }],
  [{ allow: true, secrets: { GITHUB_TOKEN: 42 } }],
  [{ allow: true }],
])("takes no decision shaped %j and keeps the card", async (bad) => {
  const w = buildAskCard();
  const result = w.plug(GITHUB);
  const id = idAt(w.frames());
  expect(w.answer({ type: "plugin_request", request_id: id, ...bad } as AskWindowAnswer)).toBe(
    false,
  );
  await Promise.resolve();
  expect([result.value, w.frames().length]).toEqual([undefined, 1]);
  w.dispose();
});

it("answers no answer on abort, shows the card stopped for 2.2 s, then removes it", async () => {
  const w = buildAskCard();
  const abort = new AbortController();
  const result = w.plug(GITHUB, abort.signal);
  abort.abort();
  const head = w.frames()[0];
  expect(head && "phase" in head ? head.phase : undefined).toBe("stopped");
  vi.advanceTimersByTime(2_199);
  expect(w.frames().length).toBe(1);
  vi.advanceTimersByTime(1);
  expect(w.frames()).toEqual([]);
  await vi.waitFor(() => expect(result.value).toBe("no answer"));
  w.dispose();
});

it("keeps a failed card with its reason until the user dismisses it, and dismisses no card in another phase", async () => {
  const w = buildAskCard();
  const failed = w.plug(GITHUB);
  const failedId = idAt(w.frames());
  w.answer(decision(failedId));
  await vi.waitFor(() => expect(failed.settle).not.toBeUndefined());
  w.plug(GITHUB);
  const busyId = idAt(w.frames(), 1);
  w.answer(decision(busyId));
  failed.settle?.({ ok: false, reason: "npx: command not found", code: "start_timeout" });
  vi.advanceTimersByTime(600_000);
  const failedFrame = w.frames()[0];
  expect(
    failedFrame?.type === "plugin_request"
      ? [failedFrame.phase, failedFrame.reason, failedFrame.code]
      : [],
  ).toEqual(["failed", "npx: command not found", "start_timeout"]);
  const both = [
    ["failed", "npx: command not found"],
    ["busy", undefined],
  ];
  expect(phases(w.frames())).toEqual(both);
  w.asks.dismiss(busyId);
  expect(phases(w.frames())).toEqual(both);
  w.asks.dismiss(failedId);
  expect(phases(w.frames())).toEqual([["busy", undefined]]);
  w.dispose();
});

it("answers no answer when the window's queue is disposed while the card shows", async () => {
  const w = buildAskCard();
  const result = w.plug(GITHUB);
  w.asks.dispose();
  await vi.waitFor(() => expect(result.value).toBe("no answer"));
  w.dispose();
});

/** Webview windows on one event bus: emit reaches every window's listen, emitTo only the target's listenOwn and every listen. */
function createBus() {
  const heard = new Map<string, string[]>();
  const listeners: { win: string; own: boolean; name: string; cb: (p: unknown) => void }[] = [];
  const deliver = (l: (typeof listeners)[number], payload: unknown): void => {
    const copy = JSON.stringify(payload);
    heard.set(l.win, [...(heard.get(l.win) ?? []), copy]);
    l.cb(JSON.parse(copy));
  };
  const add = (l: (typeof listeners)[number]) => {
    listeners.push(l);
    return () => void listeners.splice(listeners.indexOf(l), 1);
  };
  return {
    window: (win: string): BridgeTransport => ({
      emit(name, payload) {
        for (const l of [...listeners]) if (l.name === name && !l.own) deliver(l, payload);
      },
      emitTo(target, name, payload) {
        for (const l of [...listeners])
          if (l.name === name && (!l.own || l.win === target)) deliver(l, payload);
      },
      listen: (name, cb) => add({ win, own: false, name, cb }),
      listenOwn: (name, cb) => add({ win, own: true, name, cb }),
    }),
    /** The windows whose listeners were handed a payload holding `text`. */
    heardBy: (text: string) =>
      [...heard].filter(([, payloads]) => payloads.some((p) => p.includes(text))).map(([w]) => w),
  };
}

/** The main pet window's queue and Plugin request, another pet window, and main's Ask window. */
function asked() {
  const bus = createBus();
  const pet = createAskBridge(bus.window("main"), { windowKind: "pet" });
  const setAsks = vi.fn((_: AskWindowFrame[]) => {});
  const asks = wirePetAskWindow({
    surfaces: { setAsks, askChipSlot: document.createElement("div") },
    bridge: pet,
    window: {
      send: (frames) => pet.emitFrames("ask", frames),
      show() {},
      hide() {},
      resize() {},
      isOpen: () => true,
      side: () => "right",
      onShown: () => () => {},
    },
    name: () => "Rin",
  });
  // Her Ask performance's open, without its gesture: each change reaches the page.
  asks.setPerformance({
    cardsChanged: (frames) => pet.emitFrames("ask", { frames, name: "Rin" }),
    windowHidden: () => {},
  });
  const request = createPluginRequest({ asks, name: () => "Rin" });
  const otherOps = vi.fn();
  createAskBridge(bus.window("pet-b"), { windowKind: "pet" }).onOp(otherOps);
  const page = createAskBridge(bus.window("ask"), { windowKind: "ask", owner: "main" });
  const view = createAskWindowView({
    mount: document.body,
    startDragging: vi.fn(),
    answerLocalAccess: vi.fn(),
  });
  const unlink = linkAskPage({ bridge: page, view });
  const result: { value?: PluginDecision } = {};
  void request(GITHUB, new AbortController().signal).then(({ decision }) => {
    result.value = decision;
  });
  return {
    bus,
    result,
    otherOps,
    requestId: idAt(setAsks.mock.lastCall?.[0] ?? []),
    frames: () => setAsks.mock.lastCall?.[0] ?? [],
    /** The Ask window's card answering. */
    send: (answer: AskWindowAnswer) => page.emitOp({ op: "answer", answer }),
    dispose: () => {
      asks.dispose();
      unlink();
      view.dispose();
    },
  };
}

it("takes an Allow from its Ask window in the owning pet window only", async () => {
  const p = asked();
  p.send(decision(p.requestId));
  await vi.waitFor(() => expect(p.result.value).toEqual({ secrets: { GITHUB_TOKEN: "ghp_1" } }));
  expect([p.bus.heardBy("ghp_1"), p.otherOps.mock.calls]).toEqual([["main"], []]);
  p.dispose();
});

it.each([
  ["another request's id", (id: string) => decision(`${id}-old`)],
  [
    "a decision past the deadline",
    (id: string) => {
      vi.setSystemTime(60_000);
      return decision(id);
    },
  ],
])("drops %s sent from the Ask window", async (_, make) => {
  const p = asked();
  p.send(make(p.requestId));
  await Promise.resolve();
  expect([p.result.value, p.frames().length]).toEqual([undefined, 1]);
  p.dispose();
});
