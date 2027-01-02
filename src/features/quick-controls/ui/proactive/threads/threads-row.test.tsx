// @vitest-environment jsdom
// Thread reactions at the panel's public entry: its value, the two thresholds that open in place, and teardown.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import { createThreadReactionThresholdsSettings } from "../../../../../settings/threads/thread-reaction-thresholds-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { countSubscriptions, defaultQcArgs } from "../../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const normalize = (text: string | undefined | null): string =>
  (text ?? "").replace(/\s+/g, " ").trim();

let qc: ReturnType<typeof createQuickControls> | undefined;

beforeEach(() => {
  let rafId = 0;
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);
    return ++rafId;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
  localStorage.clear();
  setLocale("en");
  document.body.innerHTML = "<div></div>";
});

afterEach(() => {
  act(() => qc?.dispose());
  qc = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function build(
  options: {
    threadReactionsSettings?: ReturnType<typeof createFlagSettings>;
    threadReactionThresholdsSettings?: ReturnType<typeof createThreadReactionThresholdsSettings>;
    open?: boolean;
  } = {},
) {
  const mount = document.body.firstElementChild as HTMLElement;
  const threadReactionsSettings = options.threadReactionsSettings ?? createFlagSettings(true);
  const threadReactionThresholdsSettings =
    options.threadReactionThresholdsSettings ?? createThreadReactionThresholdsSettings();
  qc = createQuickControls({
    ...defaultQcArgs(mount),
    threadReactionsSettings,
    threadReactionThresholdsSettings,
  });
  qc.open({ page: "talk" });
  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-talk")!;
  const row = [...panel.querySelectorAll<HTMLElement>(".yui-disclosure-row")].find(
    (el) =>
      normalize(el.querySelector(".yui-disclosure-row__head .yui-row__label")?.textContent) ===
      "Sit on Threads when they pile up",
  );
  if (!row) throw new Error("Sit on Threads when they pile up row not found");
  if (options.open !== false) row.querySelector("summary")?.click();
  const value = () => normalize(row.querySelector(".yui-disclosure-row__value")?.textContent);
  const cells = (selector: string) => [
    ...row.querySelectorAll<HTMLButtonElement>(`${selector} .yui-seg__btn`),
  ];
  return {
    panel,
    row,
    value,
    cells,
    threadReactionsSettings,
    threadReactionThresholdsSettings,
  };
}

it("shows the thresholds as its value at rest and flips the switch without opening", () => {
  const { row, value, threadReactionsSettings } = build({ open: false });
  expect(value()).toBe("3 · 10 min");
  const sw = row.querySelector<HTMLButtonElement>('[role="switch"]');
  expect(sw?.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(sw!);
  expect(threadReactionsSettings.get().enabled).toBe(false);
  expect(sw?.getAttribute("aria-checked")).toBe("false");
  expect(row.querySelector("details")?.open).toBe(false);
});

it("sets the waiting Threads count from its segment, also while Thread reactions is off", () => {
  const { cells, value, threadReactionThresholdsSettings } = build({
    threadReactionsSettings: createFlagSettings(false),
  });
  const countCells = cells(".yui-reaction-thresholds-count-seg");
  expect(countCells.map((cell) => cell.textContent)).toEqual(["Off", "2", "3", "5"]);
  const five = countCells[3];
  if (!five) throw new Error("threads count '5' cell not found");
  fireEvent.click(five);

  expect(threadReactionThresholdsSettings.get()).toEqual({ count: 5, wait_min: 10 });
  expect(countCells.map((cell) => cell.getAttribute("aria-checked"))).toEqual([
    "false",
    "false",
    "false",
    "true",
  ]);
  expect(value()).toBe("5 · 10 min");
});

it("summarises the value when only one threshold is on or both are off", () => {
  const { value, threadReactionThresholdsSettings, cells } = build();
  act(() => threadReactionThresholdsSettings.setCount(0));
  expect(value()).toBe("10 min");
  act(() => threadReactionThresholdsSettings.setWait(0));
  expect(value()).toBe("Off");
  const waitCells = cells(".yui-reaction-thresholds-wait-seg");
  const thirty = waitCells.find((cell) => cell.textContent === "30 min");
  expect(thirty?.textContent).toBe("30 min");
  fireEvent.click(thirty!);
  expect(threadReactionThresholdsSettings.get()).toEqual({ count: 0, wait_min: 30 });
  expect(value()).toBe("30 min");
});

it("releases both stores' subscriptions on dispose", () => {
  const threadReactionsSettings = createFlagSettings(true);
  const threadReactionThresholdsSettings = createThreadReactionThresholdsSettings();
  const counts = [threadReactionsSettings, threadReactionThresholdsSettings].map(
    countSubscriptions,
  );
  build({ threadReactionsSettings, threadReactionThresholdsSettings });

  act(() => qc?.dispose());
  qc = undefined;

  for (const { taken, released } of counts) {
    expect(taken).toBeGreaterThan(0);
    expect(released).toBe(taken);
  }
});
