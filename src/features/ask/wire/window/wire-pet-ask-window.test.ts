// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import type { AskFrame } from "../../../../io/chat/websocket/websocket-frames";
import { setLocale } from "../../../../ui/i18n";
import { createAskPerformance } from "../../ambient/ask-performance";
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

it("speaks the confirmed card's words when the page reports shown and on chip retry", async () => {
  setLocale("en");
  let onOp: (op: AskOp) => void = () => {};
  const mount = document.createElement("div");
  document.body.append(mount);
  const shownListeners = new Set<(shown: boolean) => void>();
  const sent: Array<{ revision?: number; focusKey?: string }> = [];
  const spoken: Array<[string, string | undefined]> = [];
  let open = false;
  const win = {
    prepare: () => {
      open = true;
    },
    send: (frames: { revision?: number; focusKey?: string }) => {
      open = true;
      sent.push({ revision: frames.revision, focusKey: frames.focusKey });
    },
    show: vi.fn(),
    hide: vi.fn(),
    close: () => {
      open = false;
    },
    resize: vi.fn(),
    isOpen: () => open,
    side: () => "right" as const,
    resolveSide: async () => "right" as const,
    onShown: (cb: (shown: boolean) => void) => {
      shownListeners.add(cb);
      return () => shownListeners.delete(cb);
    },
  };
  const asks = wirePetAskWindow({
    surfaces: { setAsks: vi.fn(), askChipSlot: mount },
    bridge: {
      onOp: (cb) => {
        onOp = cb;
        return () => {};
      },
    },
    window: win,
    name: () => "Rin",
  });
  const performance = createAskPerformance({
    window: win,
    name: () => "Rin",
    renderer: { playMotion: () => null, releaseKeptMotion: () => {} },
    cancelStroll: () => {},
    filler: { pause: () => {}, resume: () => {} },
    resumeThinking: () => {},
    speech: {
      speakAside: (text, tier) => spoken.push([text, tier]),
      breakOff: () => ({
        held: Promise.resolve("cut"),
        cut: Promise.resolve(),
        say: async () => "cut",
        release: () => {},
      }),
    },
    lines: () => ({
      ask_allow: ["Can you allow this?"],
      ask_choose: ["Which one?"],
      ask_allow_interject: ["Back to this one?"],
      ask_choose_interject: ["Which one first?"],
      resume: ["Where was I?"],
    }),
    leanTail: () => {},
    isDropUnsettled: () => false,
    onDropSettled: () => () => {},
    isStanding: () => false,
    isStrolling: () => false,
    isInTurnBodyFree: () => true,
    isInTurnReactionFree: () => true,
    hasOutstandingSpeech: () => false,
    hasOpenUtterance: () => false,
  });
  asks.setPerformance(performance);

  asks.put({ answer: () => true }, card("a1"));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  // First open fails before showing; clicking the Ask chip retries with a fresh revision.
  open = false;
  for (const cb of shownListeners) cb(false);
  mount.querySelector<HTMLButtonElement>("button")?.click();
  const last = sent.at(-1)!;
  for (const cb of shownListeners) cb(true);
  onOp({ op: "shown", key: "ask:a1", revision: last.revision! });

  expect(sent.map((s) => s.revision)).toEqual([1, 2]);
  expect(spoken).toEqual([["Go?", undefined]]);
  performance.dispose();
  asks.dispose();
  mount.remove();
});
