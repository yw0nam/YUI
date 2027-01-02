// @vitest-environment jsdom
/** ask-chip.test.tsx — the Ask chip in her pet window: what it says, which side it points to, its countdown, its retry, its exit, and its locale. */

import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import { setLocale } from "../../../../ui/i18n";
import type { AskFrames } from "../../io/bridge/ask-bridge";
import { type AskChip, createAskChip } from "./ask-chip";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let chip: AskChip | undefined;

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  setLocale("en");
});

afterEach(() => {
  act(() => chip?.dispose());
  chip = undefined;
  act(() => setLocale("en"));
  document.body.innerHTML = "";
  vi.useRealTimers();
});

function ask(id: string, expiresAt?: number): AskWindowFrame {
  return {
    type: "ask",
    ask: {
      ask_id: id,
      questions: [{ id: "q1", prompt: "Ship it tonight?", choices: [], text: true }],
    },
    ...(expiresAt === undefined ? {} : { expires_at: expiresAt }),
  };
}

/** The Ask window the chip opens and follows, driven the way the controller reports. */
function fakeAskWindow() {
  let open = false;
  let side: "left" | "right" = "right";
  const listeners = new Set<(shown: boolean) => void>();
  const send = vi.fn<(frames: AskFrames) => void>();
  const show = vi.fn(() => {
    open = true;
  });
  return {
    window: {
      send,
      show,
      isOpen: () => open,
      side: () => side,
      onShown(cb: (shown: boolean) => void) {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    },
    send,
    show,
    open(on = true) {
      open = on;
    },
    setSide(next: "left" | "right") {
      side = next;
    },
    emit(shown: boolean) {
      for (const cb of [...listeners]) cb(shown);
    },
  };
}

function setup(onRetry?: () => void) {
  const mount = document.createElement("div");
  document.body.append(mount);
  const askWindow = fakeAskWindow();
  const instance = createAskChip({
    mount,
    window: askWindow.window,
    name: () => "Rin",
    ...(onRetry ? { onRetry } : {}),
  });
  chip = instance;
  const q = <T extends Element>(selector: string): T => mount.querySelector<T>(selector)!;
  return {
    askWindow,
    setFrames: (frames: AskWindowFrame[]) => act(() => instance.setFrames(frames)),
    button: () => q<HTMLButtonElement>(".yui-askchip"),
    label: () => q<HTMLElement>(".yui-askchip__label"),
    arrow: () => q<HTMLElement>(".yui-askchip__arrow"),
    time: () => q<HTMLElement>(".yui-askchip__time"),
    icon: () => mount.querySelector("[data-icon]")?.getAttribute("data-icon"),
  };
}

describe("the Ask chip", () => {
  it("shows the waiting label, whose accessible name is the same text, and takes focus", () => {
    const chip = setup();

    chip.setFrames([ask("a-1")]);

    const button = chip.button();
    expect(button.hidden).toBe(false);
    expect(button.classList.contains("is-in")).toBe(true);
    expect(chip.label().textContent).toBe("Request waiting");
    expect(button.getAttribute("aria-label")).toBe("Request waiting");
    expect(button.tabIndex).toBe(0);
    act(() => button.focus());
    expect(document.activeElement).toBe(button);
  });

  it("leads with the request icon, and with the warning once an open failed", () => {
    const chip = setup();
    chip.setFrames([ask("a-1")]);
    expect(chip.icon()).toBe("ask");

    act(() => chip.askWindow.emit(false));
    expect(chip.icon()).toBe("warn");
  });

  it("points the arrow at the side of her the shown window took", () => {
    const chip = setup();
    chip.setFrames([ask("a-1")]);
    chip.askWindow.open();
    chip.askWindow.setSide("left");
    act(() => chip.askWindow.emit(true));

    expect(chip.arrow().textContent).toBe("←");
    expect(chip.button().dataset.side).toBe("left");

    chip.askWindow.setSide("right");
    act(() => chip.askWindow.emit(true));

    expect(chip.arrow().textContent).toBe("→");
    expect(chip.button().dataset.side).toBe("right");
  });

  it("counts down the nearest deadline once later hides the card, at each second boundary", () => {
    const chip = setup();
    chip.setFrames([ask("a-2", 300_000), ask("a-1", 65_688)]);
    chip.askWindow.open();
    act(() => chip.askWindow.emit(false));

    expect(chip.time().textContent).toBe(" · 1:06");

    act(() => vi.advanceTimersByTime(688));

    expect(chip.time().textContent).toBe(" · 1:05");

    act(() => vi.advanceTimersByTime(65_000));

    expect(chip.time().textContent).toBe(" · 0:00");
    expect(vi.getTimerCount()).toBe(0);

    act(() => vi.advanceTimersByTime(5_000));

    expect(chip.time().textContent).toBe(" · 0:00");
  });

  it("ignores a card past its answer when picking the nearest deadline", () => {
    const chip = setup();
    chip.setFrames([
      ask("a-1", 65_688),
      {
        type: "local_access_request",
        request_id: "l-1",
        name: "Rin",
        kind: "folder_read",
        folder_path: "/tmp",
        target_path: "/tmp/notes",
        phase: "expired",
        expires_at: 1_000,
      },
    ]);
    chip.askWindow.open();
    act(() => chip.askWindow.emit(false));

    expect(chip.time().textContent).toBe(" · 1:06");
  });

  it("marks a failed open as retry and re-sends the cards on a click", () => {
    const chip = setup();
    const frames = [ask("a-1")];
    chip.setFrames(frames);
    act(() => chip.askWindow.emit(false));

    expect(chip.label().textContent).toBe("Open Ask window · Try again");
    expect(chip.button().getAttribute("aria-label")).toBe("Open Ask window · Try again");
    expect(chip.button().classList.contains("is-failed")).toBe(true);

    act(() => void fireEvent.click(chip.button()));

    expect(chip.askWindow.send).toHaveBeenCalledWith({ frames, name: "Rin" });
    expect(chip.label().textContent).toBe("Request waiting");
    expect(chip.button().classList.contains("is-failed")).toBe(false);
  });

  it("calls onRetry instead of re-sending the cards when a failed-open chip is clicked", () => {
    const onRetry = vi.fn();
    const chip = setup(onRetry);
    chip.setFrames([ask("a-1")]);
    act(() => chip.askWindow.emit(false));

    act(() => void fireEvent.click(chip.button()));

    expect([onRetry.mock.calls.length, chip.askWindow.send.mock.calls.length]).toEqual([1, 0]);
    expect(chip.label().textContent).toBe("Request waiting");
  });

  it("hides 200 ms after the last card goes, and a re-show cancels the stale exit", () => {
    const chip = setup();
    chip.setFrames([ask("a-1")]);

    chip.setFrames([]);

    expect(chip.button().hidden).toBe(false);
    expect(chip.button().classList.contains("is-in")).toBe(false);
    act(() => vi.advanceTimersByTime(199));
    expect(chip.button().hidden).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(chip.button().hidden).toBe(true);

    chip.setFrames([ask("a-1")]);
    chip.setFrames([]);
    act(() => vi.advanceTimersByTime(100));
    chip.setFrames([ask("a-1")]);
    act(() => vi.advanceTimersByTime(100));

    expect(chip.button().hidden).toBe(false);
  });

  it("relabels when the locale changes", () => {
    const chip = setup();
    chip.setFrames([ask("a-1")]);

    act(() => setLocale("ko"));

    expect(chip.label().textContent).toBe("요청 대기 중");
    expect(chip.button().getAttribute("aria-label")).toBe("요청 대기 중");
  });
});
