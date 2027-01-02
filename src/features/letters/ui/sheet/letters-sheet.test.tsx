// @vitest-environment jsdom
import { within } from "@testing-library/dom";
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLettersStore, type Letter } from "../../../../settings/letters/letters-store";
import {
  hoverTip,
  keyboardFocus,
  shownTip,
} from "../../../../ui/controls/tooltip/tip-test-helpers";
import { setLocale } from "../../../../ui/i18n";
import { createLettersSheet, type LetterRef, type LettersSheet } from "./letters-sheet";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: LettersSheet[] = [];

function mustWrite(
  store: ReturnType<typeof createLettersStore>,
  input: { id?: string; text: string },
  now: number,
): Letter {
  const res = store.write(input, now);
  if (typeof res === "string") throw new Error(`unexpected write refusal: ${res}`);
  return res;
}

function setup(opts?: { now?: number; markReadOnRead?: boolean; face?: HTMLElement }) {
  const now = opts?.now ?? 10_000_000;
  const store = createLettersStore();
  const host = document.createElement("div");
  document.body.append(host);
  const reads: LetterRef[] = [];
  const throws: LetterRef[] = [];
  const close = vi.fn();
  const openThings = vi.fn();
  const onHeight = vi.fn();

  const sheet = createLettersSheet(host, {
    letters: store,
    face: opts?.face,
    now: () => now,
    startDragging: () => {},
    actions: {
      read(ref) {
        reads.push(ref);
        if (opts?.markReadOnRead) store.markRead(ref.id, ref.written_at, now);
      },
      throwAway(ref) {
        throws.push(ref);
      },
      close,
      openThings,
    },
    onHeight,
  });
  mounted.push(sheet);
  return { store, host, sheet, reads, throws, close, openThings, onHeight, now };
}

beforeEach(() => {
  setLocale("en");
});

afterEach(() => {
  act(() => {
    for (const s of mounted.splice(0)) s.dispose();
  });
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("createLettersSheet", () => {
  it("showing a letter sends read for that letter only, nothing before enter or after leave, and sends it again on a rewrite", () => {
    const { store, sheet, reads } = setup();
    const older = mustWrite(store, { text: "First want." }, 1000);
    const newer = mustWrite(store, { text: "Second want." }, 2000);

    expect(reads).toEqual([]);

    act(() => sheet.enter({ name: "Yui", side: "left" }));
    expect(reads).toEqual([{ id: newer.id, written_at: 2000 }]);
    expect(reads.some((r) => r.id === older.id)).toBe(false);

    act(() => {
      mustWrite(store, { id: newer.id, text: "Second want, updated." }, 3000);
    });
    expect(reads).toEqual([
      { id: newer.id, written_at: 2000 },
      { id: newer.id, written_at: 3000 },
    ]);

    act(() => sheet.leave());
    act(() => {
      mustWrite(store, { id: newer.id, text: "Hidden rewrite." }, 4000);
    });
    expect(reads).toEqual([
      { id: newer.id, written_at: 2000 },
      { id: newer.id, written_at: 3000 },
    ]);
  });

  it("the pager goes newest to oldest, an end does nothing and keeps focus, and an arrow toward an unread letter says so in its name", () => {
    const { store, host, sheet } = setup({ markReadOnRead: true });
    const oldest = mustWrite(store, { text: "Oldest letter." }, 1000);
    const middle = mustWrite(store, { text: "Middle letter." }, 2000);
    store.markRead(middle.id, 2000, 2500);
    const newest = mustWrite(store, { text: "Newest letter." }, 3000);

    act(() => sheet.enter({ name: "Yui", side: "left" }));

    expect(host.textContent).toContain(newest.text);
    const newerBtn = within(host).queryByRole("button", { name: "Newer letter" });
    const olderBtn = within(host).queryByRole("button", { name: "Older letter, unread" });
    expect(newerBtn).not.toBeNull();
    expect(olderBtn).not.toBeNull();
    expect(newerBtn?.getAttribute("aria-disabled")).toBe("true");

    newerBtn?.focus();
    if (newerBtn) fireEvent.click(newerBtn);
    expect(host.textContent).toContain(newest.text);
    expect(document.activeElement).toBe(newerBtn);

    if (olderBtn) fireEvent.click(olderBtn);
    expect(host.textContent).toContain(middle.text);
    expect(within(host).queryByRole("button", { name: "Newer letter" })).not.toBeNull();
    const olderUnread = within(host).queryByRole("button", { name: "Older letter, unread" });
    expect(olderUnread).not.toBeNull();

    if (olderUnread) fireEvent.click(olderUnread);
    expect(host.textContent).toContain(oldest.text);
    const olderEnd = within(host).queryByRole("button", { name: "Older letter" });
    expect(olderEnd).not.toBeNull();
    expect(olderEnd?.getAttribute("aria-disabled")).toBe("true");

    olderEnd?.focus();
    if (olderEnd) fireEvent.click(olderEnd);
    expect(host.textContent).toContain(oldest.text);
    expect(document.activeElement).toBe(olderEnd);
  });

  it("throw away needs the second press, sends the shown written_at, Cancel sends nothing, and a rewrite folds the confirm", () => {
    const { store, host, sheet, throws } = setup();
    const letter = mustWrite(store, { text: "Walk in the rain." }, 1000);

    act(() => sheet.enter({ name: "Yui", side: "left" }));

    const askBtn = within(host).queryByRole("button", { name: "Throw away" });
    expect(askBtn).not.toBeNull();
    if (askBtn) fireEvent.click(askBtn);
    expect(throws).toEqual([]);

    const cancelBtn = within(host).queryByRole("button", { name: "Cancel" });
    expect(cancelBtn).not.toBeNull();
    expect(document.activeElement).toBe(cancelBtn);
    if (cancelBtn) fireEvent.click(cancelBtn);
    expect(throws).toEqual([]);
    expect(within(host).queryByRole("button", { name: "Throw it away?" })).toBeNull();

    const askAgain = within(host).queryByRole("button", { name: "Throw away" });
    expect(askAgain).not.toBeNull();
    if (askAgain) fireEvent.click(askAgain);
    expect(within(host).queryByRole("button", { name: "Throw it away?" })).not.toBeNull();

    act(() => {
      mustWrite(store, { id: letter.id, text: "Walk in the rain, rewritten." }, 2000);
    });
    expect(within(host).queryByRole("button", { name: "Throw it away?" })).toBeNull();

    const reAsk = within(host).queryByRole("button", { name: "Throw away" });
    expect(reAsk).not.toBeNull();
    if (reAsk) fireEvent.click(reAsk);
    expect(throws).toEqual([]);

    const confirmBtn = within(host).queryByRole("button", { name: "Throw it away?" });
    expect(confirmBtn).not.toBeNull();
    if (confirmBtn) fireEvent.click(confirmBtn);
    expect(throws).toEqual([{ id: letter.id, written_at: 2000 }]);
  });

  it("past letters open from the list and count as read, and with no letter at all the note names the row and asks for Things to do", () => {
    const { store, host, sheet, reads, openThings } = setup();
    const past = mustWrite(store, { text: "Cloud names from last week." }, 1000);
    store.close(past.id, 2000);

    act(() => sheet.enter({ name: "Yui", side: "left" }));

    expect(host.textContent).toContain("No new letters.");
    const pastBtn = within(host).queryByRole("button", { name: "Past letters" });
    expect(pastBtn).not.toBeNull();
    if (pastBtn) fireEvent.click(pastBtn);

    const rowBtn = within(host).queryByRole("button", { name: /Cloud names from last week\./ });
    expect(rowBtn).not.toBeNull();
    if (rowBtn) fireEvent.click(rowBtn);
    const body = within(host).getByRole("region", { name: "Letter text" });
    expect(body.textContent).toContain("Cloud names from last week.");
    expect(within(body).queryByText("Yui")).not.toBeNull();
    expect(reads).toEqual([{ id: past.id, written_at: 1000 }]);

    act(() => {
      store.throwAway(past.id, 1000);
    });
    expect(host.textContent).toContain("No letters yet.");
    expect(host.textContent).toContain("Pick “Free time” in Things to do.");

    const openBtn = within(host).queryByRole("button", { name: "Open Things to do" });
    expect(openBtn).not.toBeNull();
    if (openBtn) fireEvent.click(openBtn);
    expect(openThings).toHaveBeenCalledTimes(1);
  });

  it("shows and reads a letter that arrives while the sheet shows the empty or no-new-letter note", () => {
    const { store, host, sheet, reads } = setup();

    act(() => sheet.enter({ name: "Yui", side: "left" }));
    expect(host.textContent).toContain("No letters yet.");
    expect(reads).toEqual([]);

    let arrived!: Letter;
    act(() => {
      arrived = mustWrite(store, { text: "Just found a quiet trail." }, 5000);
    });

    expect(host.textContent).toContain("Just found a quiet trail.");
    expect(host.textContent).not.toContain("No letters yet.");
    expect(reads).toEqual([{ id: arrived.id, written_at: 5000 }]);
  });

  it("moves focus to Throw away after Cancel and to the body after a user view change or throw, but not on store updates", () => {
    const { store, host, sheet } = setup();
    const open = mustWrite(store, { text: "Open want." }, 2000);
    const past = mustWrite(store, { text: "Past want." }, 1000);
    store.close(past.id, 1500);

    act(() => sheet.enter({ name: "Yui", side: "left" }));
    const body = within(host).queryByRole("region", { name: "Letter text" });
    expect(body).not.toBeNull();

    const askBtn = within(host).queryByRole("button", { name: "Throw away" });
    if (askBtn) fireEvent.click(askBtn);
    const cancelBtn = within(host).queryByRole("button", { name: "Cancel" });
    if (cancelBtn) fireEvent.click(cancelBtn);
    expect(document.activeElement).toBe(within(host).queryByRole("button", { name: "Throw away" }));

    const pastBtn = within(host).queryByRole("button", { name: "Past letters" });
    if (pastBtn) fireEvent.click(pastBtn);
    expect(document.activeElement).toBe(body);

    const rowBtn = within(host).queryByRole("button", { name: /Past want\./ });
    rowBtn?.focus();
    if (rowBtn) fireEvent.click(rowBtn);
    expect(document.activeElement).toBe(body);

    const pastAsk = within(host).queryByRole("button", { name: "Throw away" });
    if (pastAsk) fireEvent.click(pastAsk);
    const pastConfirm = within(host).queryByRole("button", { name: "Throw it away?" });
    if (pastConfirm) fireEvent.click(pastConfirm);
    act(() => {
      store.throwAway(past.id, 1000);
    });
    expect(document.activeElement).toBe(body);

    const closeBtn = within(host).queryByRole("button", { name: "Close" });
    closeBtn?.focus();
    expect(document.activeElement).toBe(closeBtn);

    act(() => {
      mustWrite(store, { id: open.id, text: "Open want, rewritten." }, 3000);
    });
    expect(document.activeElement).toBe(closeBtn);
  });

  it.each([
    [true, "auto"],
    [false, "smooth"],
  ] as const)("Read on scrolls with %s reduced motion using behavior %s", (reduced, behavior) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" && reduced,
    }));
    const { store, host, sheet } = setup();
    mustWrite(store, { text: "A letter long enough to read on." }, 1000);
    act(() => sheet.enter({ name: "Yui", side: "left" }));
    const body = host.querySelector<HTMLElement>(".yui-letters__body");
    if (!body) throw new Error("letter body not rendered");
    const scrollBy = vi.fn<(options?: ScrollToOptions) => void>();
    body.scrollBy = scrollBy as unknown as typeof body.scrollBy;

    fireEvent.click(within(host).getByRole("button", { name: "Read on" }));

    expect(scrollBy.mock.calls.map(([options]) => options?.behavior)).toEqual([behavior]);
  });

  it("mounts her face element in the card head when provided", () => {
    const face = document.createElement("span");
    const { host, sheet } = setup({ face });

    act(() => sheet.enter({ name: "Yui", side: "left" }));
    const head = host.querySelector(".yui-letters__head");
    expect(head?.contains(face)).toBe(true);
    expect(head?.textContent).toContain("Yui");
  });

  it("tips the icon buttons through the shared tooltip, dismisses on Escape before closing, and clears on leave", () => {
    vi.useFakeTimers();
    const { store, host, sheet, close } = setup();
    mustWrite(store, { text: "Older open letter." }, 1000);
    mustWrite(store, { text: "Newer open letter." }, 2000);
    const past = mustWrite(store, { text: "Past letter." }, 500);
    store.close(past.id, 1500);

    act(() => sheet.enter({ name: "Yui", side: "left" }));

    const closeBtn = within(host).getByRole("button", { name: "Close" });
    const newerBtn = within(host).getByRole("button", { name: "Newer letter" });
    const olderBtn = within(host).getByRole("button", { name: "Older letter, unread" });
    const readOnBtn = within(host).getByRole("button", { name: "Read on" });

    expect(newerBtn.getAttribute("aria-disabled")).toBe("true");
    for (const [btn, label] of [
      [closeBtn, "Close"],
      [newerBtn, "Newer letter"],
      [olderBtn, "Older letter, unread"],
      [readOnBtn, "Read on"],
    ] as const) {
      expect(btn.hasAttribute("title")).toBe(false);
      keyboardFocus(btn);
      act(() => vi.advanceTimersByTime(1));
      expect(shownTip()).toBe(label);
    }

    keyboardFocus(closeBtn);
    act(() => vi.advanceTimersByTime(1));
    expect(shownTip()).toBe("Close");
    act(() => {
      fireEvent.keyDown(closeBtn, { key: "Escape" });
      vi.advanceTimersByTime(1);
    });
    expect(shownTip()).toBeUndefined();
    expect(close).not.toHaveBeenCalled();

    fireEvent.click(within(host).getByRole("button", { name: "Past letters" }));
    const backBtn = within(host).getByRole("button", { name: "Back" });
    expect(backBtn.hasAttribute("title")).toBe(false);
    keyboardFocus(backBtn);
    act(() => vi.advanceTimersByTime(1));
    expect(shownTip()).toBe("Back");

    act(() => {
      fireEvent.keyDown(backBtn, { key: "Escape" });
      vi.advanceTimersByTime(1);
    });
    expect(shownTip()).toBeUndefined();
    expect(close).not.toHaveBeenCalled();

    hoverTip(backBtn);
    act(() => vi.advanceTimersByTime(150));
    expect(shownTip()).toBe("Back");

    act(() => sheet.leave());
    act(() => vi.advanceTimersByTime(1));
    expect(shownTip()).toBeUndefined();
  });
});
