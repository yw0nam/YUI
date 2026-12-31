// @vitest-environment jsdom
/** threads-chip.test.ts — the Threads chip drawn from the snapshot's Threads: count, icon, visibility, and the arrival wiggle. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./threads-chip.css", () => ({}));

import type { Thread } from "../../../../contract";
import { createDelegationChipSettings } from "../../../../settings/panels/delegation-chip-settings";
import { setLocale } from "../../../../ui/i18n";
import { createThreadsChip } from "./threads-chip";

function thread(id: string, source: string, updated_at: number, waiting = true): Thread {
  return {
    id,
    source,
    title: id,
    state: waiting ? "input-required" : "working",
    entries: [],
    created_at: 1,
    updated_at,
    entry_count: 0,
  };
}

let mount: HTMLElement;
const chips: { dispose(): void }[] = [];
beforeEach(() => {
  setLocale("en");
  document.body.innerHTML = "";
  mount = document.createElement("div");
  document.body.appendChild(mount);
});

afterEach(() => {
  for (const chip of chips.splice(0)) chip.dispose();
});

function build(isDndOn: () => boolean = () => false) {
  const chip = createThreadsChip({
    mount,
    collapsed: createDelegationChipSettings(),
    onOpen: vi.fn(),
    isDndOn,
  });
  chips.push(chip);
  const button = () => mount.querySelector<HTMLButtonElement>(".yui-threadchip")!;
  return { chip, button };
}

it("hides at zero waiting and shows the count otherwise", () => {
  const { chip, button } = build();

  chip.update([thread("w", "codex", 5, false)]);
  expect(button().hidden).toBe(true);

  chip.update([thread("a", "codex", 5)]);
  expect(button().hidden).toBe(false);
  expect(button().querySelector(".yui-floating-chip__count")!.textContent).toBe("1");

  chip.update([{ ...thread("a", "codex", 6), read: true }]);
  expect(button().hidden).toBe(true);
});

it("hides while the window is open, at any count, and returns on close while something waits", () => {
  const { chip, button } = build();
  chip.update([thread("a", "codex", 5)]);

  chip.setWindowOpen(true);
  expect(button().hidden).toBe(true);

  chip.setWindowOpen(false);
  expect(button().hidden).toBe(false);
  expect(button().querySelector(".yui-floating-chip__count")!.textContent).toBe("1");

  chip.setWindowOpen(true);
  chip.update([thread("a", "codex", 6, false)]);
  chip.setWindowOpen(false);
  expect(button().hidden).toBe(true);
});

it("draws one Threads icon, the label and the count, whatever sources wait", () => {
  const { chip, button } = build();

  chip.update([
    thread("ci", "github-ci", 10, false),
    thread("c1", "codex", 9),
    thread("cc", "claude-code", 8),
    thread("s", "slack", 6),
  ]);

  expect({
    icons: [...button().querySelectorAll("[data-icon]")].map((i) => i.getAttribute("data-icon")),
    text: [...button().querySelectorAll("span")].map((part) => part.textContent),
  }).toEqual({ icons: ["threads"], text: ["Waiting for you", "3"] });
});

it("does not wiggle for a Thread that starts waiting during do-not-disturb", () => {
  let dnd = false;
  const { chip, button } = build(() => dnd);
  chip.update([thread("a", "codex", 5)]);

  dnd = true;
  chip.update([thread("a", "codex", 5), thread("b", "codex", 6)]);

  expect(button().classList.contains("is-wiggle")).toBe(false);
});

it("wiggles only when a new Thread id starts waiting", () => {
  const { chip, button } = build();
  const wiggling = () => button().classList.contains("is-wiggle");

  chip.update([thread("a", "codex", 1)]);
  expect(wiggling()).toBe(false);

  chip.update([thread("a", "codex", 2)]);
  expect(wiggling()).toBe(false);

  chip.update([thread("b", "slack", 3), thread("a", "codex", 2)]);
  expect(wiggling()).toBe(true);

  button().dispatchEvent(new Event("animationend"));
  chip.update([thread("b", "slack", 3)]);
  expect(wiggling()).toBe(false);

  chip.setWindowOpen(true);
  chip.update([thread("c", "claude-code", 4)]);
  expect(wiggling()).toBe(false);

  chip.setWindowOpen(false);
  expect(wiggling()).toBe(false);
});

describe("slotRect", () => {
  const RECT = { x: 12, y: 34, width: 56, height: 32 };

  // jsdom has no layout, so the rect is a stub that records the chip's state at the moment of the read.
  function measured(folded = false) {
    const collapsed = createDelegationChipSettings();
    collapsed.setCollapsed(folded);
    const chip = createThreadsChip({ mount, collapsed, onOpen: vi.fn(), isDndOn: () => false });
    chips.push(chip);
    const button = mount.querySelector<HTMLButtonElement>(".yui-threadchip")!;
    const seen: { hidden: boolean; measuring: boolean; mini: boolean }[] = [];
    button.getBoundingClientRect = () => {
      seen.push({
        hidden: button.hidden === true,
        measuring: button.classList.contains("is-measuring"),
        mini: button.classList.contains("is-mini"),
      });
      return { ...RECT, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
    };
    return { chip, button, seen };
  }

  it("returns the rect of a shown chip as it is", () => {
    const { chip, button, seen } = measured();
    chip.update([thread("a", "codex", 5)]);

    expect(chip.slotRect()).toEqual(RECT);
    expect(seen).toEqual([{ hidden: false, measuring: false, mini: false }]);
    expect(button.hidden).toBe(false);
  });

  it.each([
    false,
    true,
  ])("reads a hidden chip's slot unhidden through a class and leaves it hidden, folded=%s", (folded) => {
    const { chip, button, seen } = measured(folded);
    chip.update([thread("w", "codex", 5, false)]);

    expect(chip.slotRect()).toEqual(RECT);
    expect(seen).toEqual([{ hidden: false, measuring: true, mini: folded }]);
    expect(button.hidden).toBe(true);
    expect(button.classList.contains("yui-floating-chip")).toBe(true);
    expect(button.classList.contains("yui-threadchip")).toBe(true);
    expect(button.classList.contains("is-mini")).toBe(folded);
  });
});
