// @vitest-environment jsdom
/** settings-request.test.ts — a Settings request as the user meets it in the card, and what it resolves to. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BridgeTransport } from "../../../../io/bridge/core/bridge-core";
import type {
  AskWindowAnswer,
  AskWindowFrame,
} from "../../../../io/chat/tools/run/settings-request-frame";
import type { SettingsChange } from "../../../../settings/agent-access/document";
import { setLocale } from "../../../../ui/i18n";
import { createAskBridge } from "../../io/bridge/ask-bridge";
import { createAskWindowView } from "../../ui/window/ask-window-view";
import { linkAskPage } from "../page/link-ask-page";
import { wirePetAskWindow } from "../window/wire-pet-ask-window";
import { buildAskCard, cardButton, SCREENSHOT, shownText } from "./ask-test-helpers";
import { createSettingsRequest, type SettingsDecision } from "./settings-request";

const TITLE = "Rin wants to change settings";
const SHARED = "Applies to every character";
const REQUESTS: SettingsChange = {
  path: "privacy.screen_requests",
  labelKey: "screenshot.request_label",
  from: false,
  to: true,
};
const TIER2: SettingsChange = {
  path: "limits.tier2_max",
  labelKey: "reactions.rate_tier2_label",
  from: 3,
  to: 5,
};
const THREE = [SCREENSHOT, REQUESTS, TIER2];

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  setLocale("en");
  document.body.innerHTML = "";
});
afterEach(() => vi.useRealTimers());

it("shows one change with the why and the shared line, Deny in the neutral tone and Allow ready", () => {
  const w = buildAskCard();
  w.request([SCREENSHOT], undefined, "to see your code");
  expect(w.shown()).toEqual([
    TITLE,
    "Send my screen with every message (off → on)",
    "“to see your code”",
    SHARED,
  ]);
  expect(w.button("Deny")?.matches("[class*=danger]")).toBe(false);
  expect(w.button("Allow")?.disabled).toBe(false);
  w.dispose();
});

it.each([
  ["Allow", { allow: ["privacy.screenshot"] }],
  ["Deny", { allow: [] }],
])("answers %s on one click with %j and closes the card", async (label, expected) => {
  const w = buildAskCard();
  const result = w.request([SCREENSHOT]);
  expect(w.shown()?.[0]).toBe(TITLE);
  w.click(label);
  await vi.waitFor(() => expect(result.value).toEqual(expected));
  expect(w.shown()).toBeNull();
  w.dispose();
});

it("shows three changes unchecked with Allow disabled, and Allow 2 writes the two checked in their order", async () => {
  const w = buildAskCard();
  const result = w.request(THREE);
  expect(w.shown()).toEqual([
    TITLE,
    "Send my screen with every message (off → on)",
    "Let her look at my screen (off → on)",
    "Times she speaks up per hour (3 → 5)",
    SHARED,
  ]);
  expect(w.button("Allow")?.disabled).toBe(true);
  w.check(2, 0);
  expect(w.button("Allow 2")?.disabled).toBe(false);
  w.click("Allow 2");
  await vi.waitFor(() =>
    expect(result.value).toEqual({ allow: ["privacy.screenshot", "limits.tier2_max"] }),
  );
  w.dispose();
});

it("opens a focused note with Add a note, and Deny carries the trimmed note", async () => {
  const w = buildAskCard();
  const result = w.request(THREE);
  w.note("  only the bubble  ");
  expect([document.activeElement === w.field(), w.button("Add a note")]).toEqual([true, undefined]);
  w.click("Deny");
  await vi.waitFor(() => expect(result.value).toEqual({ allow: [], note: "only the bubble" }));
  w.dispose();
});

it.each([
  [[0, 1], "Allow 2", ["privacy.screenshot", "privacy.screen_requests"]],
  [[], "Deny", []],
])("sends on Enter in the note with %j checked what the hint names, %s", async (checks, action, allow) => {
  const w = buildAskCard();
  const result = w.request(THREE);
  w.check(...checks);
  w.note("keep the wait at 10");
  expect(w.card()?.querySelector(".yui-settings-card__hint")?.textContent).toBe(
    `Enter sends ${action}, Shift+Enter starts a new line`,
  );
  w.enter();
  await vi.waitFor(() => expect(result.value).toEqual({ allow, note: "keep the wait at 10" }));
  w.dispose();
});

it.each([
  { isComposing: true },
  { keyCode: 229 },
  { shiftKey: true },
])("sends nothing on an Enter with %j", async (init) => {
  const w = buildAskCard();
  const result = w.request([SCREENSHOT]);
  w.note("only the bubble");
  w.enter(init);
  await Promise.resolve();
  expect([result.value, w.field()?.value]).toEqual([undefined, "only the bubble"]);
  w.dispose();
});

it.each(["expiry", "abort"])("answers no answer on %s and closes the card", async (event) => {
  const w = buildAskCard();
  const abort = new AbortController();
  const result = w.request([SCREENSHOT], abort.signal);
  expect(w.shown()).not.toBeNull();
  if (event === "abort") abort.abort();
  else {
    vi.advanceTimersByTime(59_999);
    expect(w.shown()).not.toBeNull();
    vi.advanceTimersByTime(1);
  }
  await vi.waitFor(() => expect(result.value).toBe("no answer"));
  expect(w.shown()).toBeNull();
  w.dispose();
});

it("holds a second request behind the open one, and each resolves with its own decision", async () => {
  const w = buildAskCard();
  const first = w.request([SCREENSHOT]);
  const second = w.request([REQUESTS]);
  expect(w.frames().length).toBe(2);

  w.click("Allow");
  await vi.waitFor(() => expect(first.value).toEqual({ allow: ["privacy.screenshot"] }));
  expect(w.shown()).toEqual([TITLE, "Let her look at my screen (off → on)", SHARED]);

  w.click("Deny");
  await vi.waitFor(() => expect(second.value).toEqual({ allow: [] }));
  expect(w.shown()).toBeNull();
  w.dispose();
});

it("answers no answer for every request when the window's queue is disposed, and for one asked after", async () => {
  const w = buildAskCard();
  const shown = w.request([SCREENSHOT]);
  w.asks.dispose();
  const late = w.request([SCREENSHOT]);
  await vi.waitFor(() => expect([shown.value, late.value]).toEqual(["no answer", "no answer"]));
  expect(w.setAsks).toHaveBeenLastCalledWith([]);
  expect(w.shown()).toBeNull();
  w.dispose();
});

/** One bus for two windows that copies each payload as a webview event does; a send to a label reaches every listener. */
function createFakeTransport(): BridgeTransport {
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  const emit = (name: string, payload: unknown): void => {
    for (const cb of [...(listeners.get(name) ?? [])]) cb(JSON.parse(JSON.stringify(payload)));
  };
  const listen = (name: string, cb: (p: unknown) => void) => {
    const set = listeners.get(name) ?? new Set();
    listeners.set(name, set);
    set.add(cb);
    return () => void set.delete(cb);
  };
  return { emit, emitTo: (_, name, payload) => emit(name, payload), listen, listenOwn: listen };
}

/** The pet window's queue and Settings request over the bridge to its Ask window's page. */
function asked() {
  const transport = createFakeTransport();
  const pet = createAskBridge(transport, { windowKind: "pet" });
  const page = createAskBridge(transport, { windowKind: "ask", owner: "main" });
  const setAsks = vi.fn((_: AskWindowFrame[]) => {});
  const close = vi.fn();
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
  // Her Ask performance's open and close, without its gesture: cards reach the page, none closes it.
  asks.setPerformance({
    cardsChanged: (frames) =>
      frames.length === 0 ? close() : pet.emitFrames("ask", { frames, name: "Rin" }),
    windowHidden: () => {},
  });
  const request = createSettingsRequest({ asks, name: () => "Rin" });
  const mount = document.createElement("div");
  document.body.append(mount);
  const view = createAskWindowView({
    mount,
    startDragging: vi.fn(),
    answerLocalAccess: vi.fn(),
  });
  const unlink = linkAskPage({ bridge: page, view });
  const result: { value?: SettingsDecision } = {};
  void request({ changes: [SCREENSHOT] }, new AbortController().signal).then((value) => {
    result.value = value;
  });
  const head = setAsks.mock.lastCall?.[0][0];
  return {
    root: mount,
    result,
    /** Whether the queue published no card left, which closes her Ask window. */
    closed: () => close.mock.calls.length > 0,
    requestId: head?.type === "settings_request" ? head.request_id : undefined,
    /** A decision as the Ask window's channel carries it, whatever its shape. */
    send: (answer: object) => page.emitOp({ op: "answer", answer: answer as AskWindowAnswer }),
    dispose: () => {
      asks.dispose();
      unlink();
      view.dispose();
    },
  };
}

it("resolves a request allowed on its Ask window's card", async () => {
  const p = asked();
  expect(shownText(p.root)).toEqual([
    TITLE,
    "Send my screen with every message (off → on)",
    SHARED,
  ]);
  cardButton(p.root, "Allow")?.click();
  await vi.waitFor(() => expect(p.result.value).toEqual({ allow: ["privacy.screenshot"] }));
  expect(p.closed()).toBe(true);
  p.dispose();
});

it.each([
  [{ allow: null }],
  [{ allow: ["privacy.screenshot"], note: 42 }],
])("takes no decision shaped %j from the Ask window and keeps the card", async (bad) => {
  const p = asked();
  expect(shownText(p.root)).toEqual([
    TITLE,
    "Send my screen with every message (off → on)",
    SHARED,
  ]);
  p.send({ type: "settings_request", request_id: p.requestId, ...bad });
  await Promise.resolve();
  expect([p.result.value, shownText(p.root)?.[0]]).toEqual([undefined, TITLE]);
  p.dispose();
});
