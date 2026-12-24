// @vitest-environment jsdom
/** active-hours-editor.test.tsx — the day row's span editor through the settings panel. */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Card,
  EMPTY_CARD,
  type PersonaConfig,
} from "../../../../../config/validators/persona/types";
import {
  type ActiveHoursSettingsStore,
  createActiveHoursSettings,
} from "../../../../../settings/active-hours/active-hours-settings";
import { createBasePaceSettings } from "../../../../../settings/active-hours/base-pace-settings";
import type { Span } from "../../../../../settings/active-hours/spans";
import type { PersistedStorage } from "../../../../../settings/persisted-store";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs, optionNames, pickOption } from "../../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const YUI_SPANS: Span[] = [
  { start: "08:00", end: "12:00", pace: "low" },
  { start: "12:00", end: "22:00", pace: "normal" },
  { start: "22:00", end: "03:00", pace: "high" },
];

const yuiCard = (): Card => ({
  ...EMPTY_CARD,
  name: "Yui",
  extensions: { yui: { active_hours: YUI_SPANS } },
});

const persona: PersonaConfig = {
  framing: { en: "f", ja: "f", ko: "f" },
  user_fallback: { en: "User", ja: "ユーザー", ko: "사용자" },
  cards: { en: yuiCard(), ja: yuiCard(), ko: yuiCard() },
};

function memoryStorage<T>(): PersistedStorage<T> {
  let saved: T | null = null;
  return {
    load: () => saved,
    save: (s) => {
      saved = s;
    },
  };
}

describe("createQuickControls — active hours", () => {
  let mount: HTMLElement;
  let store: ActiveHoursSettingsStore;
  let qc: ReturnType<typeof createQuickControls>;

  const build = (extra?: Partial<Parameters<typeof createQuickControls>[0]>) => {
    store = createActiveHoursSettings({ storage: memoryStorage() });
    qc = createQuickControls({
      ...defaultQcArgs(mount),
      activeHoursSettings: store,
      basePaceSettings: createBasePaceSettings(),
      getPersona: () => persona,
      ...extra,
    });
    qc.open({ page: "talk" });
    const day = qc.el.querySelector<HTMLElement>(".yui-day-row");
    day?.querySelector("summary")?.click();
    return day;
  };

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    localStorage.clear();
    sessionStorage.clear();
    setLocale("en");
    document.body.innerHTML = "";
    mount = document.createElement("div");
    document.body.appendChild(mount);
  });

  afterEach(() => {
    act(() => qc.dispose());
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  const rows = () => qc.el.querySelectorAll<HTMLElement>(".yui-hours__span");
  const timesOf = (row: HTMLElement) => row.querySelectorAll<HTMLInputElement>(".yui-time-input");
  const paceOf = (row: HTMLElement) => row.querySelector<HTMLElement>(".yui-hours__pace")!;

  it("renders the card's three spans: start, end, pace, next day on the wrapped one", async () => {
    build();
    const list = rows();
    expect(list).toHaveLength(3);
    expect(timesOf(list[0]!)[0]!.value).toBe("08:00");
    expect(timesOf(list[0]!)[1]!.value).toBe("12:00");
    expect(paceOf(list[0]!).textContent).toBe("Less");
    expect(await optionNames(paceOf(list[0]!))).toEqual(["More", "Normal", "Less", "Replies only"]);
    expect(paceOf(list[1]!).textContent).toBe("Normal");
    expect(paceOf(list[2]!).textContent).toBe("More");
    expect(timesOf(list[2]!)[1]!.value).toBe("03:00");
    expect(list[2]!.textContent).toContain("next day");
    expect(list[1]!.textContent).not.toContain("next day");
    // The card's spans are in use, so no reset action shows yet.
    const reset = within(qc.el.querySelector<HTMLElement>(".yui-day-row")!)
      .getAllByRole("button", { hidden: true })
      .find((b) => b.textContent === "Reset to default");
    expect(reset?.hidden).toBe(true);
  });

  it("renders no next-day mark on a span whose start equals its end", () => {
    build();
    act(() => store.setSpans([{ start: "09:00", end: "09:00", pace: "normal" }]));
    const row = rows()[0]!;
    expect(timesOf(row)[0]!.value).toBe("09:00");
    expect(timesOf(row)[1]!.value).toBe("09:00");
    expect(row.textContent).not.toContain("next day");
  });

  it("drops the next-day mark when an edit makes the end equal the start", () => {
    build();
    const row = rows()[2]!;
    expect(row.textContent).toContain("next day");
    fireEvent.change(timesOf(row)[1]!, { target: { value: "22:00" } });
    expect(row.textContent).not.toContain("next day");
  });

  it("writes the spans on change, not while a time input is being typed", () => {
    build();
    const end = timesOf(rows()[0]!)[1]!;
    fireEvent.input(end, { target: { value: "13:00" } });
    expect(store.get().spans).toBeNull();
    fireEvent.change(end, { target: { value: "13:00" } });
    expect(store.get().spans?.[0]).toEqual({ start: "08:00", end: "13:00", pace: "low" });
  });

  it("writes the whole list on a pace edit, shows Reset to default, and reset returns the store to null", async () => {
    build();
    expect(rows()).toHaveLength(3);
    await pickOption(paceOf(rows()[1]!), "Replies only");
    expect(store.get().spans).toEqual([
      { start: "08:00", end: "12:00", pace: "low" },
      { start: "12:00", end: "22:00", pace: "off" },
      { start: "22:00", end: "03:00", pace: "high" },
    ]);
    const reset = within(qc.el.querySelector<HTMLElement>(".yui-day-row")!).getByRole("button", {
      name: "Reset to default",
    });
    expect(reset.hidden).toBe(false);
    fireEvent.click(reset);
    expect(store.get().spans).toBeNull();
    expect(reset.hidden).toBe(true);
  });

  it("renders the day strip but no day row without the active hours store", () => {
    qc = createQuickControls({
      ...defaultQcArgs(mount),
      basePaceSettings: createBasePaceSettings(),
    });
    qc.open();
    expect(qc.el.querySelector(".yui-day")).not.toBeNull();
    expect(qc.el.querySelector(".yui-day-row")).toBeNull();
  });
});
