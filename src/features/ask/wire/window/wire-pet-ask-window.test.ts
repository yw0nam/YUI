// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import type { AskFrame } from "../../../../io/chat/push/push-frames";
import { setLocale } from "../../../../ui/i18n";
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
  const performance = { cardsChanged: vi.fn() };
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
    cardsChanged: vi.fn(),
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
