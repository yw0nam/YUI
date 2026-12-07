// @vitest-environment jsdom
/** local-access-request.test.ts — a Local access request in the Ask queue and across the Ask window bridge. */

import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type {
  LocalAccessRequestFrame,
  LocalAccessRequestResult,
} from "../../../../contract/local-access";
import type { BridgeTransport } from "../../../../io/bridge/core/bridge-core";
import type {
  AskWindowAnswer,
  AskWindowFrame,
} from "../../../../io/chat/tools/run/settings-request-frame";
import { setLocale } from "../../../../ui/i18n";
import { createAskBridge } from "../../io/bridge/ask-bridge";
import { createAskWindowView } from "../../ui/window/ask-window-view";
import { linkAskPage } from "../page/link-ask-page";
import { wirePetAskWindow } from "../window/wire-pet-ask-window";
import { createAskQueue } from "./ask-queue";
import { cardButton, shownCard } from "./ask-test-helpers";
import { createLocalAccessRequest } from "./local-access-request";

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  setLocale("en");
  document.body.innerHTML = "";
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

function buildQueueHarness() {
  let answer!: (value: AskWindowAnswer) => boolean;
  const setAsks = vi.fn((_: AskWindowFrame[]) => {});
  const asks = createAskQueue({
    surfaces: {
      setAsks,
      onAskAnswer: (cb) => {
        answer = cb;
      },
    },
  });
  const request = createLocalAccessRequest({ asks, name: () => "Yui" });
  const frames = () => setAsks.mock.lastCall?.[0] ?? [];
  const head = (): LocalAccessRequestFrame | undefined => {
    const first = frames()[0];
    return first?.type === "local_access_request" ? first : undefined;
  };
  return {
    asks,
    setAsks,
    frames,
    head,
    answer: (value: AskWindowAnswer) => answer(value),
    ask: (
      params: Parameters<typeof request>[0],
      signal?: AbortSignal,
    ): { value?: LocalAccessRequestResult } => {
      const result: { value?: LocalAccessRequestResult } = {};
      void request(params, signal).then((value) => {
        result.value = value;
      });
      return result;
    },
    dispose: () => asks.dispose(),
  };
}

/** One bus for two windows that copies each payload as a webview event does. */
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

function buildBridgeHarness(
  params: Parameters<ReturnType<typeof createLocalAccessRequest>>[0] = {
    kind: "folder_write",
    folder_path: "~/Desktop/docs",
    why: "Fixing the three typos in notes.md.",
  },
) {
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
    name: () => "Yui",
  });
  asks.setPerformance({
    cardsChanged: (frames) =>
      frames.length === 0 ? close() : pet.emitFrames("ask", { frames, name: "Yui" }),
  });
  const request = createLocalAccessRequest({ asks, name: () => "Yui" });
  const mount = document.createElement("div");
  document.body.append(mount);
  const view = createAskWindowView({ mount, startDragging: vi.fn() });
  const unlink = linkAskPage({ bridge: page, view });
  const result: { value?: LocalAccessRequestResult } = {};
  void request(params).then((value) => {
    result.value = value;
  });
  const head = setAsks.mock.lastCall?.[0][0];
  return {
    root: mount,
    result,
    closed: () => close.mock.calls.length > 0,
    requestId: head?.type === "local_access_request" ? head.request_id : undefined,
    send: (answer: object) => page.emitOp({ op: "answer", answer: answer as AskWindowAnswer }),
    dispose: () => {
      asks.dispose();
      unlink();
      act(() => view.dispose());
    },
  };
}

it.each([
  [true, { allow: true }],
  [false, { allow: false }],
])("queues a 60 s local access frame and resolves allow=%s with %j", async (allow, expected) => {
  const q = buildQueueHarness();
  const result = q.ask({
    kind: "exec",
    folder_path: "~/Desktop/app",
    command: "pnpm vitest run --project unit",
    why: "Running the unit suite.",
  });
  const frame = q.head();
  expect(frame).toEqual({
    type: "local_access_request",
    request_id: expect.any(String),
    name: "Yui",
    kind: "exec",
    folder_path: "~/Desktop/app",
    command: "pnpm vitest run --project unit",
    why: "Running the unit suite.",
    expires_at: 60_000,
  });

  expect(
    q.answer({ type: "local_access_request", request_id: frame?.request_id ?? "", allow }),
  ).toBe(true);
  await vi.waitFor(() => expect(result.value).toEqual(expected));
  expect(q.frames()).toEqual([]);
  q.dispose();
});

it.each([
  [
    "trimmed note",
    false,
    "  Run only render-turn.test.ts  ",
    { allow: false, note: "Run only render-turn.test.ts" },
  ],
  ["whitespace-only note omitted", true, "   \n\t  ", { allow: true }],
  [
    "note capped at 200 code points",
    false,
    "😀".repeat(205),
    { allow: false, note: "😀".repeat(200) },
  ],
])("handles %s on decision", async (_label, allow, note, expected) => {
  const q = buildQueueHarness();
  const result = q.ask({ kind: "folder_read", folder_path: "~/Desktop/docs" });
  const id = q.head()?.request_id ?? "";
  expect(q.answer({ type: "local_access_request", request_id: id, allow, note })).toBe(true);
  await vi.waitFor(() => expect(result.value).toEqual(expected));
  q.dispose();
});

it.each(["expiry", "abort"])("resolves no answer on %s and closes the card", async (event) => {
  const q = buildQueueHarness();
  const abort = new AbortController();
  const result = q.ask({ kind: "folder_write", folder_path: "~/Desktop/docs" }, abort.signal);
  expect(q.frames().length).toBe(1);

  if (event === "abort") {
    abort.abort();
  } else {
    vi.advanceTimersByTime(59_999);
    expect(q.frames().length).toBe(1);
    vi.advanceTimersByTime(1);
  }

  await vi.waitFor(() => expect(result.value).toBe("no answer"));
  expect(q.frames()).toEqual([]);
  q.dispose();
});

it("resolves no answer immediately for a pre-aborted signal without queueing a frame", async () => {
  const q = buildQueueHarness();
  const abort = new AbortController();
  abort.abort();
  const result = q.ask({ kind: "folder_read", folder_path: "~/Desktop/docs" }, abort.signal);
  await vi.waitFor(() => expect(result.value).toBe("no answer"));
  expect(q.setAsks).not.toHaveBeenCalled();
  q.dispose();
});

it("resolves no answer when the queue is disposed and ignores stale replies after settle", async () => {
  const q = buildQueueHarness();
  const first = q.ask({ kind: "folder_write", folder_path: "~/Desktop/docs" });
  const firstId = q.head()?.request_id ?? "";
  expect(q.answer({ type: "local_access_request", request_id: firstId, allow: true })).toBe(true);
  await vi.waitFor(() => expect(first.value).toEqual({ allow: true }));
  expect(q.answer({ type: "local_access_request", request_id: firstId, allow: false })).toBe(false);

  const open = q.ask({ kind: "folder_read", folder_path: "~/Desktop/docs" });
  const openId = q.head()?.request_id ?? "";
  q.asks.dispose();
  const late = q.ask({ kind: "folder_read", folder_path: "~/Desktop/docs" });
  await vi.waitFor(() => expect([open.value, late.value]).toEqual(["no answer", "no answer"]));
  expect(q.answer({ type: "local_access_request", request_id: openId, allow: true })).toBe(false);
  expect(first.value).toEqual({ allow: true });
});

it("resolves a local access decision across the Ask window bridge and closes the window", async () => {
  const p = buildBridgeHarness();
  expect(shownCard(p.root)).not.toBeNull();
  const allowBtn = cardButton(p.root, "Allow");
  if (allowBtn) act(() => void fireEvent.click(allowBtn));
  await vi.waitFor(() => expect(p.result.value).toEqual({ allow: true }));
  expect(p.closed()).toBe(true);
  p.dispose();
});

it.each([
  [{ allow: "yes" }],
  [{ allow: true, note: 42 }],
])("ignores a malformed local access decision %j from the Ask window bridge", async (bad) => {
  const p = buildBridgeHarness();
  expect(shownCard(p.root)).not.toBeNull();
  p.send({ type: "local_access_request", request_id: p.requestId, ...bad });
  await Promise.resolve();
  expect([p.result.value, shownCard(p.root) !== null]).toEqual([undefined, true]);
  p.dispose();
});
