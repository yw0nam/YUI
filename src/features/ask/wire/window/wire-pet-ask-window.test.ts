// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import type { AskFrame } from "../../../../io/chat/websocket/websocket-frames";
import { setLocale } from "../../../../ui/i18n";
import type { AskOp } from "../../io/bridge/ask-bridge";
import { wirePetAskWindow } from "./wire-pet-ask-window";

const card = (id: string): AskFrame => ({
  type: "ask",
  ask: {
    ask_id: id,
    questions: [{ id: "q1", prompt: "Go?", choices: [{ id: "yes", label: "Yes" }], text: false }],
  },
});

it("tells the performance only once attached", () => {
  setLocale("en");
  const setAsks = vi.fn();
  const mount = document.createElement("div");
  const performance = { cardsChanged: vi.fn(), windowHidden: vi.fn() };
  const asks = wirePetAskWindow({
    surfaces: { setAsks, askChipSlot: mount },
    bridge: { onOp: () => () => {} },
    window: {
      send: vi.fn(),
      show: vi.fn(),
      hide: vi.fn(),
      resize: vi.fn(),
      isOpen: () => false,
      side: () => "right",
      onShown: () => () => {},
    },
    name: () => "Rin",
  });

  const first = card("a1");
  asks.put({ answer: () => true }, first);
  expect(setAsks).toHaveBeenCalledExactlyOnceWith([first]);
  expect(mount.querySelector("button")?.hidden).toBe(false);

  asks.setPerformance(performance);
  expect(performance.cardsChanged).not.toHaveBeenCalled();

  const second = card("a2");
  asks.put({ answer: () => true }, second);
  expect(performance.cardsChanged).toHaveBeenCalledExactlyOnceWith([first, second]);
});

it("tells her performance that the user hid the window", () => {
  setLocale("en");
  let onOp: (op: AskOp) => void = () => {};
  const hide = vi.fn();
  const performance = { cardsChanged: vi.fn(), windowHidden: vi.fn() };
  const asks = wirePetAskWindow({
    surfaces: { setAsks: vi.fn(), askChipSlot: document.createElement("div") },
    bridge: {
      onOp: (cb) => {
        onOp = cb;
        return () => {};
      },
    },
    window: {
      send: vi.fn(),
      show: vi.fn(),
      hide,
      resize: vi.fn(),
      isOpen: () => true,
      side: () => "right",
      onShown: () => () => {},
    },
    name: () => "Rin",
  });
  asks.setPerformance(performance);

  onOp({ op: "later" });

  expect([hide.mock.calls.length, performance.windowHidden.mock.calls.length]).toEqual([1, 1]);
});

it("passes the shown page and its revision to her performance", () => {
  setLocale("en");
  let onOp: (op: AskOp) => void = () => {};
  const performance = {
    cardsChanged: vi.fn(),
    windowHidden: vi.fn(),
    cardShown: vi.fn(),
    retryOpen: vi.fn(),
  };
  const asks = wirePetAskWindow({
    surfaces: { setAsks: vi.fn(), askChipSlot: document.createElement("div") },
    bridge: {
      onOp: (cb) => {
        onOp = cb;
        return () => {};
      },
    },
    window: {
      send: vi.fn(),
      show: vi.fn(),
      hide: vi.fn(),
      resize: vi.fn(),
      isOpen: () => false,
      side: () => "right",
      onShown: () => () => {},
    },
    name: () => "Rin",
  });
  asks.setPerformance(performance);

  onOp({ op: "shown", key: "ask:a1", revision: 7 });

  expect(performance.cardShown).toHaveBeenCalledExactlyOnceWith("ask:a1", 7);
  asks.dispose();
});

it("retries a failed open through her performance when the Ask chip is clicked", () => {
  setLocale("en");
  const mount = document.createElement("div");
  document.body.append(mount);
  const shownListeners = new Set<(shown: boolean) => void>();
  const performance = {
    cardsChanged: vi.fn(),
    windowHidden: vi.fn(),
    cardShown: vi.fn(),
    retryOpen: vi.fn(),
  };
  const send = vi.fn();
  const asks = wirePetAskWindow({
    surfaces: { setAsks: vi.fn(), askChipSlot: mount },
    bridge: { onOp: () => () => {} },
    window: {
      send,
      show: vi.fn(),
      hide: vi.fn(),
      resize: vi.fn(),
      isOpen: () => false,
      side: () => "right",
      onShown: (cb) => {
        shownListeners.add(cb);
        return () => shownListeners.delete(cb);
      },
    },
    name: () => "Rin",
  });
  asks.setPerformance(performance);
  asks.put({ answer: () => true }, card("a1"));
  for (const cb of shownListeners) cb(false);
  const chip = mount.querySelector<HTMLButtonElement>("button");
  expect(chip?.hidden).toBe(false);

  chip?.click();

  expect([performance.retryOpen.mock.calls.length, send.mock.calls.length]).toEqual([1, 0]);
  asks.dispose();
  mount.remove();
});
