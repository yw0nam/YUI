// @vitest-environment jsdom
import { within } from "@testing-library/dom";
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLettersStore, type Letter } from "../../../../settings/letters/letters-store";
import { setLocale } from "../../../../ui/i18n";
import { INTERACTIVE_OVERLAY_SELECTORS } from "../../../../ui/surfaces/interactive-overlay";
import { createLetterMark, type LetterMark } from "./letter-mark";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: LetterMark[] = [];

function mustWrite(
  store: ReturnType<typeof createLettersStore>,
  text: string,
  now: number,
): Letter {
  const res = store.write({ text }, now);
  if (typeof res === "string") throw new Error(`unexpected write refusal: ${res}`);
  return res;
}

beforeEach(() => {
  setLocale("en");
});

afterEach(() => {
  vi.useRealTimers();
  act(() => {
    for (const m of mounted.splice(0)) m.dispose();
  });
  document.body.replaceChildren();
});

describe("createLetterMark", () => {
  it("shows while an open letter is unread, goes when the last one is read, calls onPress, and names her in the status line when a letter comes", () => {
    const store = createLettersStore();
    const ui = document.createElement("div");
    ui.className = "yui-ui";
    document.body.append(ui);
    const onPress = vi.fn();

    const mark = createLetterMark(ui, {
      letters: store,
      name: () => "Yui",
      place: () => ({ x: 94, y: 300 }),
      onPress,
    });
    mounted.push(mark);

    const status = within(ui).queryByRole("status");
    expect(status).not.toBeNull();
    expect(status?.textContent).toBe("");
    expect(within(ui).queryByRole("button", { name: "Open letter, unread" })).toBeNull();

    let first!: Letter;
    act(() => {
      first = mustWrite(store, "Rainy night walk.", 1000);
    });

    const btn = within(ui).queryByRole("button", { name: "Open letter, unread" });
    expect(btn).not.toBeNull();
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => btn?.matches(sel))).toBe(true);
    expect(status?.textContent).toBe("A letter from Yui has come.");

    if (btn) fireEvent.click(btn);
    expect(onPress).toHaveBeenCalledTimes(1);

    let second!: Letter;
    act(() => {
      second = mustWrite(store, "Robot finger.", 2000);
    });
    act(() => {
      store.markRead(first.id, 1000, 3000);
    });
    expect(within(ui).queryByRole("button", { name: "Open letter, unread" })).not.toBeNull();

    act(() => {
      store.markRead(second.id, 2000, 4000);
    });
    expect(within(ui).queryByRole("button", { name: "Open letter, unread" })).toBeNull();
    const anyMatch = INTERACTIVE_OVERLAY_SELECTORS.flatMap((sel) => [...ui.querySelectorAll(sel)]);
    expect(anyMatch).toEqual([]);
  });

  it("stays off and unhit while place returns null, then appears after the next read", () => {
    vi.useFakeTimers();
    const store = createLettersStore();
    mustWrite(store, "Waiting for her model.", 1000);
    const ui = document.createElement("div");
    ui.className = "yui-ui";
    document.body.append(ui);

    let nextPoint: { x: number; y: number } | null = null;
    const mark = createLetterMark(ui, {
      letters: store,
      name: () => "Yui",
      place: () => nextPoint,
      onPress: vi.fn(),
    });
    mounted.push(mark);

    expect(within(ui).queryByRole("button", { name: "Open letter, unread" })).toBeNull();
    expect(INTERACTIVE_OVERLAY_SELECTORS.flatMap((sel) => [...ui.querySelectorAll(sel)])).toEqual(
      [],
    );

    nextPoint = { x: 94, y: 300 };
    act(() => {
      vi.advanceTimersByTime(250);
    });

    const btn = within(ui).queryByRole("button", { name: "Open letter, unread" });
    expect(btn).not.toBeNull();
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => btn?.matches(sel))).toBe(true);
  });

  it("clamps a place outside the window inside it", () => {
    vi.useFakeTimers();
    const store = createLettersStore();
    mustWrite(store, "Near the edge.", 1000);
    const ui = document.createElement("div");
    ui.className = "yui-ui";
    Object.defineProperty(ui, "clientWidth", { value: 400 });
    Object.defineProperty(ui, "clientHeight", { value: 600 });
    document.body.append(ui);

    let nextPoint = { x: -100, y: -40 };
    const mark = createLetterMark(ui, {
      letters: store,
      name: () => "Yui",
      place: () => nextPoint,
      onPress: vi.fn(),
    });
    mounted.push(mark);

    const posEl = ui.querySelector<HTMLElement>(".yui-letter-mark-pos");
    expect(posEl).not.toBeNull();
    const centre = () => {
      const m = posEl?.style.transform.match(/translate3d\((-?[\d.]+)px,\s*(-?[\d.]+)px/);
      if (!m) return null;
      return { x: Number(m[1]) + 28, y: Number(m[2]) + 28 };
    };

    expect(centre()).toEqual({ x: 36, y: 36 });

    nextPoint = { x: 500, y: 650 };
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(centre()).toEqual({ x: 364, y: 564 });
  });
});
