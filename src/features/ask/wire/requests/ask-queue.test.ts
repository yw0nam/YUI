// @vitest-environment jsdom
/** ask-queue.test.ts — the cards a window holds open: the WebSocket client's Asks and the client's requests. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AskFrame } from "../../../../io/chat/websocket/websocket-frames";
import { setLocale } from "../../../../ui/i18n";
import { type AskOwner, createAskQueue } from "./ask-queue";
import { buildAskCard, SCREENSHOT } from "./ask-test-helpers";

const TITLE = "Rin wants to change settings";

const ask = (id: string, choices = [{ id: "once", label: "Allow Once" }]): AskFrame => ({
  type: "ask",
  ask: {
    ask_id: id,
    questions: [{ id: "q1", prompt: `Run ${id}?`, choices, text: false }],
  },
});

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  setLocale("en");
  document.body.innerHTML = "";
});
afterEach(() => vi.useRealTimers());

it("closes a Settings request queued behind a WebSocket Ask 60 s after its arrival, with no answer", async () => {
  const w = buildAskCard();
  w.push(ask("p1"));
  vi.advanceTimersByTime(10_000);
  const result = w.request([SCREENSHOT]);
  vi.advanceTimersByTime(59_999);
  await Promise.resolve();
  expect([result.value, w.frames().length]).toEqual([undefined, 2]);
  vi.advanceTimersByTime(1);
  await vi.waitFor(() => expect(result.value).toBe("no answer"));
  expect(w.shown()).toEqual(["Run p1?"]);
  w.dispose();
});

it("keeps a WebSocket Ask's own expires_at behind a Settings request", () => {
  const w = buildAskCard();
  w.request([SCREENSHOT]);
  w.push({ ...ask("p1"), expires_at: 30_000 });
  expect(w.frames().map((frame) => frame.expires_at)).toEqual([60_000, 30_000]);
  w.dispose();
});

it("holds a WebSocket Ask behind a shown request, and its Answer then reaches the socket", async () => {
  const w = buildAskCard();
  const result = w.request([SCREENSHOT]);
  w.push(ask("p1"));
  expect(w.shown()?.[0]).toBe(TITLE);
  w.click("Allow");
  await vi.waitFor(() => expect(result.value).toEqual({ allow: ["privacy.screenshot"] }));
  expect(w.shown()).toEqual(["Run p1?"]);
  w.choose("Allow Once");
  expect(w.sendAnswer).toHaveBeenCalledExactlyOnceWith({
    type: "answer",
    ask_id: "p1",
    answers: { q1: { choice: "once" } },
  });
  expect(w.shown()).toBeNull();
  w.dispose();
});

it("shows a request after a WebSocket Ask answered before it, and ignores a late Answer to that Ask", async () => {
  const w = buildAskCard();
  w.push(ask("settings-request-1", [{ id: "allow", label: "Allow" }]));
  w.choose("Allow");
  const result = w.request([SCREENSHOT]);
  w.end("settings-request-1");
  expect(w.shown()?.[0]).toBe(TITLE);
  expect(w.answer({ ask_id: "settings-request-1", answers: { q1: { choice: "allow" } } })).toBe(
    false,
  );
  await Promise.resolve();
  expect(result.value).toBeUndefined();
  w.dispose();
});

it("replaces a frame in place only within the owner that put it", () => {
  const setAsks = vi.fn();
  const asks = createAskQueue({ surfaces: { setAsks, onAskAnswer: () => {} } });
  const a: AskOwner = { answer: () => true };
  const b: AskOwner = { answer: () => true };
  asks.put(a, ask("x"));
  asks.put(b, ask("x", [{ id: "b", label: "B" }]));
  asks.put(a, ask("x", [{ id: "a2", label: "A2" }]));
  expect(setAsks).toHaveBeenLastCalledWith([
    ask("x", [{ id: "a2", label: "A2" }]),
    ask("x", [{ id: "b", label: "B" }]),
  ]);
  asks.dispose();
});

it("sends the Answer to the second open Ask while the first stays open", () => {
  const w = buildAskCard();
  w.push(ask("p1"));
  w.push(ask("p2"));
  expect(w.answer({ ask_id: "p2", answers: { q1: { choice: "once" } } })).toBe(true);
  expect(w.sendAnswer).toHaveBeenCalledExactlyOnceWith({
    type: "answer",
    ask_id: "p2",
    answers: { q1: { choice: "once" } },
  });
  expect(w.shown()).toEqual(["Run p1?"]);
  w.dispose();
});

it("gives a shown Ask no decision and a shown Settings request no Answer, though their ids match", async () => {
  const w = buildAskCard();
  w.push(ask("x"));
  expect(w.shown()).toEqual(["Run x?"]);
  expect(w.answer({ type: "settings_request", request_id: "x", allow: [] })).toBe(false);
  expect([w.sendAnswer.mock.calls, w.shown()]).toEqual([[], ["Run x?"]]);
  w.end("x");

  const result = w.request([SCREENSHOT]);
  expect(w.shown()?.[0]).toBe(TITLE);
  const head = w.setAsks.mock.lastCall?.[0][0];
  const id = head?.type === "settings_request" ? head.request_id : "";
  expect(w.answer({ ask_id: id, answers: { q1: { choice: "allow" } } })).toBe(false);
  await Promise.resolve();
  expect([result.value, w.shown()?.[0]]).toEqual([undefined, TITLE]);
  w.dispose();
});
