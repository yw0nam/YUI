// @vitest-environment jsdom
// Screen changes at the panel's public entry: the switch row that opens the three timing knobs in place.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createScreenKnobSettings,
  type ScreenOverrides,
} from "../../../../../settings/capture/screen-settings";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { countSubscriptions, defaultQcArgs } from "../../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCREEN_DEFAULTS: ScreenOverrides = {
  prev_dwell_ms: 600_000,
  settle_ms: 90_000,
  long_session_ms: 2_700_000,
};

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
    screenSettings?: ReturnType<typeof createFlagSettings>;
    screenKnobSettings?: ReturnType<typeof createScreenKnobSettings>;
    getScreenDefaults?: () => ScreenOverrides | undefined;
    open?: boolean;
  } = {},
) {
  const mount = document.body.firstElementChild as HTMLElement;
  qc = createQuickControls({
    ...defaultQcArgs(mount),
    screenSettings: options.screenSettings ?? createFlagSettings(true),
    screenKnobSettings: options.screenKnobSettings ?? createScreenKnobSettings(),
    getScreenDefaults: options.getScreenDefaults ?? (() => SCREEN_DEFAULTS),
  });
  qc.open({ page: "talk" });
  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-talk")!;
  if (options.open !== false) {
    const row = [...panel.querySelectorAll<HTMLElement>(".yui-disclosure-row")].find(
      (el) =>
        el.querySelector(".yui-disclosure-row__head .yui-row__label")?.textContent ===
        "On app switches and long stretches",
    );
    row?.querySelector("summary")?.click();
  }
  const shown = (id: string) => panel.querySelector<HTMLInputElement>(id)?.value;
  return { qc, panel, shown };
}

function commit(input: HTMLInputElement | null, value: string) {
  if (!input) return;
  act(() => input.focus());
  fireEvent.change(input, { target: { value } });
  act(() => input.blur());
}

describe("createQuickControls — screen changes", () => {
  it("renders the screen row only with both its stores", () => {
    const cases = [
      {
        stores: {
          screenSettings: createFlagSettings(true),
          screenKnobSettings: createScreenKnobSettings(),
        },
        present: true,
      },
      { stores: { screenSettings: createFlagSettings(true) }, present: false },
      { stores: { screenKnobSettings: createScreenKnobSettings() }, present: false },
    ];
    for (const { stores, present } of cases) {
      const mount = document.body.firstElementChild as HTMLElement;
      qc = createQuickControls({ ...defaultQcArgs(mount), ...stores } as Parameters<
        typeof createQuickControls
      >[0]);
      qc.open({ page: "talk" });
      const panel = qc.el.querySelector<HTMLElement>("#yui-panel-talk")!;
      expect(panel.querySelector("#yui-screen-settle") !== null).toBe(present);
      act(() => qc?.dispose());
      qc = undefined;
    }
  });

  it("shows the config defaults in display units while nothing is overridden", () => {
    const { shown, panel } = build();
    expect(shown("#yui-screen-prev-dwell")).toBe("10");
    expect(shown("#yui-screen-settle")).toBe("90");
    expect(shown("#yui-screen-long-session")).toBe("45");
    expect(
      [...panel.querySelectorAll(".yui-disclosure-row__body .yui-row__label")].map(
        (el) => el.textContent,
      ),
    ).toEqual(["Leaving an app used for", "Ignore glances under", "Long stretch after"]);
  });

  it("shows the stored override instead of the config default", () => {
    const screenKnobSettings = createScreenKnobSettings();
    screenKnobSettings.set({ settle_ms: 30_000 });
    const { shown } = build({ screenKnobSettings });

    expect(shown("#yui-screen-settle")).toBe("30");
    expect(shown("#yui-screen-prev-dwell")).toBe("10");
  });

  it("reflects an external knob edit", () => {
    const screenKnobSettings = createScreenKnobSettings();
    const { shown } = build({ screenKnobSettings });

    act(() => screenKnobSettings.set({ settle_ms: 30_000 }));

    expect(shown("#yui-screen-settle")).toBe("30");
  });

  it("commits a knob in minutes on blur", () => {
    const screenKnobSettings = createScreenKnobSettings();
    const { panel } = build({ screenKnobSettings });
    const input = panel.querySelector<HTMLInputElement>("#yui-screen-long-session");

    commit(input, "30");

    expect(screenKnobSettings.get().long_session_ms).toBe(1_800_000);
    expect(input?.value).toBe("30");
  });

  it.each([
    {
      name: "a knob in seconds",
      id: "#yui-screen-settle",
      key: "settle_ms" as const,
      over: { typed: "5000", committed: 600_000, shown: "600" },
      under: { typed: "2", committed: 5_000, shown: "5" },
    },
    {
      name: "a knob typed as a fraction",
      id: "#yui-screen-settle",
      key: "settle_ms" as const,
      over: { typed: "0.3", committed: 0, shown: "90" },
    },
  ])("keeps a typed $name within its row's bounds", ({ id, key, over, under }) => {
    const screenKnobSettings = createScreenKnobSettings();
    const { panel } = build({ screenKnobSettings });
    const input = panel.querySelector<HTMLInputElement>(id);
    expect(input).not.toBeNull();

    commit(input, over.typed);
    expect(screenKnobSettings.get()[key]).toBe(over.committed);
    expect(input?.value).toBe(over.shown);

    if (!under) return;
    commit(input, under.typed);
    expect(screenKnobSettings.get()[key]).toBe(under.committed);
    expect(input?.value).toBe(under.shown);
  });

  it("clears the override when the knob is emptied, falling back to the config default", () => {
    const screenKnobSettings = createScreenKnobSettings();
    const { panel } = build({ screenKnobSettings });
    const input = panel.querySelector<HTMLInputElement>("#yui-screen-settle");

    commit(input, "30");
    expect(screenKnobSettings.get().settle_ms).toBe(30_000);

    commit(input, "");
    expect(screenKnobSettings.get().settle_ms).toBe(0);
    expect(input?.value).toBe("90");
  });

  it("keeps an ArrowUp on a knob at its max from stepping past it", () => {
    const screenKnobSettings = createScreenKnobSettings();
    screenKnobSettings.set({ settle_ms: 600_000 });
    const { panel } = build({ screenKnobSettings });
    const setSpy = vi.spyOn(screenKnobSettings, "set");
    const input = panel.querySelector<HTMLInputElement>("#yui-screen-settle");
    expect(input).not.toBeNull();
    if (!input) return;

    expect(input.value).toBe("600");
    act(() => input.focus());
    fireEvent.keyDown(input, { key: "ArrowUp" });

    expect(input.value).toBe("600");
    expect(setSpy).not.toHaveBeenCalled();
    expect(screenKnobSettings.get().settle_ms).toBe(600_000);
  });

  it("does not commit a numeric knob on every keystroke", () => {
    const screenKnobSettings = createScreenKnobSettings();
    const { panel } = build({ screenKnobSettings });
    const setSpy = vi.spyOn(screenKnobSettings, "set");
    const input = panel.querySelector<HTMLInputElement>("#yui-screen-settle");

    expect(input).not.toBeNull();
    if (!input) return;
    act(() => input.focus());
    for (const partial of ["3", "30"]) {
      fireEvent.change(input, { target: { value: partial } });
    }
    expect(setSpy).not.toHaveBeenCalled();
    expect(screenKnobSettings.get().settle_ms).toBe(0);

    act(() => input.blur());
    expect(screenKnobSettings.get().settle_ms).toBe(30_000);
  });

  it("detaches the knob listeners on dispose", () => {
    const screenKnobSettings = createScreenKnobSettings();
    const { panel } = build({ screenKnobSettings });
    const input = panel.querySelector<HTMLInputElement>("#yui-screen-settle");
    expect(input).not.toBeNull();

    act(() => qc?.dispose());
    qc = undefined;
    commit(input, "30");

    expect(screenKnobSettings.get().settle_ms).toBe(0);
  });

  it("releases every flag and knob subscription on dispose", () => {
    const screenSettings = createFlagSettings(true);
    const screenKnobSettings = createScreenKnobSettings();
    const counts = [screenSettings, screenKnobSettings].map(countSubscriptions);
    build({ screenSettings, screenKnobSettings });

    act(() => qc?.dispose());
    qc = undefined;

    for (const { taken, released } of counts) {
      expect(taken).toBeGreaterThan(0);
      expect(released).toBe(taken);
    }
  });
});
