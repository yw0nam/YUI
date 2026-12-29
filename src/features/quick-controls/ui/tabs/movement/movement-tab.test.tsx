// @vitest-environment jsdom
// The Movement tab at the panel's public entry: its rows at rest, the rows that open in place,
// values that update on a closed row, its state rows, and the group help.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBubbleDisplaySettings } from "../../../../../settings/appearance/bubble-display-settings";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";
import { openAndFocus } from "../open-and-focus";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const normalize = (text: string | undefined | null): string =>
  (text ?? "").replace(/\s+/g, " ").trim();

/** The names and values a tab shows at rest, in document order. */
function restRows(root: HTMLElement): string[] {
  const nodes = root.querySelectorAll<HTMLElement>(
    ".yui-tabgroup__title, .yui-tabgroup__scope, .yui-disclosure-row__head, .yui-tabgroup .yui-row, .yui-tabgroup .yui-gain, .yui-tabgroup > .yui-seg",
  );
  const out: string[] = [];
  for (const el of nodes) {
    const summary = el.tagName === "SUMMARY";
    const closed = summary
      ? el.parentElement?.parentElement?.closest("details:not([open])")
      : el.closest("details:not([open])");
    if (closed) continue;
    if (
      el.classList.contains("yui-tabgroup__title") ||
      el.classList.contains("yui-tabgroup__scope")
    ) {
      out.push(normalize(el.textContent));
      continue;
    }
    if (summary) {
      const value = el.querySelector(".yui-disclosure-row__value")?.textContent ?? "";
      const label = el.querySelector(".yui-row__label")?.textContent ?? "";
      out.push(normalize(value ? `${label} ${value}` : label));
      continue;
    }
    if (el.classList.contains("yui-seg")) {
      out.push(normalize(el.querySelector(".yui-seg__btn[aria-checked=true]")?.textContent));
      continue;
    }
    if (el.closest(".yui-disclosure-row__body")) continue;
    if (el.classList.contains("yui-gain")) {
      out.push(
        normalize(
          `${el.querySelector(".yui-gain__label")?.textContent} ${el.querySelector(".yui-gain__value")?.textContent}`,
        ),
      );
      continue;
    }
    const label = el.querySelector(".yui-row__label")?.textContent ?? "";
    const checked = el.querySelector(".yui-seg__btn[aria-checked=true]")?.textContent ?? "";
    out.push(normalize(`${label} ${checked}`));
  }
  return out;
}

const disclosureByLabel = (root: HTMLElement, label: string): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>(".yui-disclosure-row")].find(
    (row) =>
      normalize(row.querySelector(".yui-disclosure-row__head .yui-row__label")?.textContent) ===
      label,
  );

const summaryOf = (row: HTMLElement | undefined): HTMLElement | undefined =>
  row?.querySelector<HTMLElement>("summary") ?? undefined;

const detailsOf = (row: HTMLElement | undefined): HTMLDetailsElement | undefined =>
  row?.querySelector<HTMLDetailsElement>("details") ?? undefined;

const disclosureValue = (row: HTMLElement | undefined): string =>
  normalize(row?.querySelector(".yui-disclosure-row__value")?.textContent);

const cell = (root: ParentNode, name: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll<HTMLButtonElement>(".yui-seg__btn")].find(
    (b) => normalize(b.textContent) === name,
  );

const switchByLabel = (root: ParentNode, label: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find(
    (b) => b.getAttribute("aria-label") === label,
  );

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

describe("createQuickControls — Movement tab", () => {
  let mount: HTMLElement;
  let built: ReturnType<typeof createQuickControls>[];

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    localStorage.clear();
    setLocale("en");
    mount = document.body.appendChild(document.createElement("div"));
    built = [];
  });

  afterEach(() => {
    act(() => {
      for (const qc of built.splice(0)) qc.dispose();
    });
    document.body.innerHTML = "";
    localStorage.clear();
    vi.restoreAllMocks();
  });

  function buildMovement(extra: Partial<Parameters<typeof createQuickControls>[0]> = {}) {
    const bubbleDisplaySettings = createBubbleDisplaySettings();
    const playfulReactionsSettings = createFlagSettings(true);
    const windowPushOtherAppsSettings = createFlagSettings(false);
    const gazeSettings = createFlagSettings(true);
    const climbSettings = createFlagSettings(true);
    const fallSettings = createFlagSettings(true);
    const entranceSettings = createFlagSettings(true);
    const toolPanelsSettings = createFlagSettings(true);
    const reactionMarksSettings = createFlagSettings(true);
    const listOpenApps = vi.fn(async () => ["OBS Studio"]);
    const qc = createQuickControls({
      ...defaultQcArgs(mount),
      windows: true,
      bubbleDisplaySettings,
      playfulReactionsSettings,
      windowPushOtherAppsSettings,
      gazeSettings,
      climbSettings,
      fallSettings,
      entranceSettings,
      toolPanelsSettings,
      reactionMarksSettings,
      listOpenApps,
      ...extra,
    });
    built.push(qc);
    qc.open({ page: "movement" });
    return {
      qc,
      bubbleDisplaySettings,
      playfulReactionsSettings,
      windowPushOtherAppsSettings,
      gazeSettings,
      climbSettings,
      fallSettings,
      entranceSettings,
      toolPanelsSettings,
      reactionMarksSettings,
      listOpenApps,
      panel: qc.el.querySelector<HTMLElement>("#yui-panel-movement")!,
      advanced: qc.el.querySelector<HTMLDetailsElement>(
        "#yui-panel-movement details.yui-tabadvanced__fold",
      )!,
    };
  }

  it("shows the Movement rows and their values at rest", () => {
    const { panel } = buildMovement();
    expect(restRows(panel)).toEqual([
      "When alone",
      "Follow cursor",
      "Sit on windows Experimental",
      "Fall when let go",
      "Hide while presenting",
      "Playful reactions None",
      "Bubble",
      "After she speaks Recede",
    ]);
  });

  it("flips each plain switch row without opening anything", () => {
    const { panel, advanced, gazeSettings, climbSettings, fallSettings } = buildMovement();
    const gaze = switchByLabel(panel, "Follow cursor");
    const climb = switchByLabel(panel, "Sit on windows");
    const fall = switchByLabel(panel, "Fall when let go");
    const presentation = switchByLabel(panel, "Hide while presenting");
    expect(advanced.open).toBe(false);
    for (const sw of [gaze, climb, fall, presentation]) {
      expect(sw?.getAttribute("aria-checked")).toBe("true");
      fireEvent.click(sw!);
      expect(sw?.getAttribute("aria-checked")).toBe("false");
    }
    expect(gazeSettings.get().enabled).toBe(false);
    expect(climbSettings.get().enabled).toBe(false);
    expect(fallSettings.get().enabled).toBe(false);
  });

  it("shows the climb badge and hides the presentation row outside Windows", () => {
    const { panel } = buildMovement();
    expect(normalize(panel.querySelector(".yui-badge")?.textContent)).toBe("Experimental");

    act(() => built[0]!.dispose());
    built.pop();
    const other = buildMovement({ windows: false });
    expect(switchByLabel(other.panel, "Hide while presenting")).toBeUndefined();
  });

  it("opens Playful reactions in place, adds an excluded app, and shows the count on the closed row", async () => {
    const { panel, advanced } = buildMovement();
    const row = disclosureByLabel(panel, "Playful reactions");
    expect(row).toBeDefined();
    if (!row) return;
    expect(disclosureValue(row)).toBe("None");
    fireEvent.click(summaryOf(row)!);
    expect(detailsOf(row)?.open).toBe(true);
    const input = row.querySelector<HTMLInputElement>('input[aria-label="Excluded app name"]');
    expect(input).not.toBeNull();
    if (!input) return;
    await settle();
    expect(
      [...row.querySelectorAll(".yui-excluded-apps__chip")].map((c) => normalize(c.textContent)),
    ).toEqual(["OBS Studio"]);

    fireEvent.change(input, { target: { value: "Blender" } });
    const form = input.closest("form")!;
    fireEvent.submit(form);
    expect(disclosureValue(row)).toBe("1 excluded");
    expect(advanced.open).toBe(false);
    expect(row.querySelector(".yui-excluded-apps__name")?.textContent).toBe("Blender");
    expect(document.activeElement).toBe(input);
  });

  it("dims Mouth tape but not the excluded-apps list, which noticing shares, while Playful reactions is off", () => {
    const { panel, advanced, qc, playfulReactionsSettings } = buildMovement();
    const row = disclosureByLabel(panel, "Playful reactions");
    expect(row).toBeDefined();
    if (!row) return;
    fireEvent.click(summaryOf(row)!);
    const list = row.querySelector<HTMLElement>(".yui-excluded-apps");
    const sw = switchByLabel(row, "Playful reactions");
    fireEvent.click(sw!);
    expect(playfulReactionsSettings.get().enabled).toBe(false);
    expect(list?.classList.contains("is-dim")).toBe(false);
    expect(
      row.querySelector<HTMLInputElement>('input[aria-label="Excluded app name"]')?.disabled,
    ).toBe(false);

    fireEvent.click(advanced.querySelector("summary")!);
    const tapeGroup = qc.el.querySelector<HTMLElement>(".yui-mouth-tape-group");
    expect(tapeGroup?.classList.contains("is-dim")).toBe(true);
    const tape = switchByLabel(panel, "Tape her mouth when muted");
    expect(tape?.disabled).toBe(false);
  });

  it("shows the bubble display row with three choices and changes the mode on click", () => {
    const { panel, bubbleDisplaySettings } = buildMovement();
    const row = panel.querySelector<HTMLElement>(".yui-bubble-display");
    expect(row).not.toBeNull();
    if (!row) return;
    expect(normalize(row.querySelector(".yui-row__label")?.textContent)).toBe("After she speaks");
    expect([...row.querySelectorAll(".yui-seg__btn")].map((b) => normalize(b.textContent))).toEqual(
      ["Recede", "Keep until dismissed", "Voice only"],
    );
    expect(cell(row, "Recede")?.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(cell(row, "Voice only")!);
    expect(bubbleDisplaySettings.get().mode).toBe("voice_only");
    expect(cell(row, "Voice only")?.getAttribute("aria-checked")).toBe("true");
  });

  it("counts the Advanced rows and opens Expression and motion and Don't disturb", () => {
    const { panel, advanced, onGainPreview } = builtGainPreview();
    expect(normalize(advanced.querySelector("summary")?.textContent)).toBe("Advanced · 6");
    expect(advanced.open).toBe(false);
    fireEvent.click(advanced.querySelector("summary")!);
    expect(advanced.open).toBe(true);
    expect(
      [...panel.querySelectorAll(".yui-tabgroup__title")].map((el) => normalize(el.textContent)),
    ).toEqual(["When alone", "Bubble", "Expression and motion", "Don't disturb"]);

    const gain = advanced.querySelector<HTMLElement>(".yui-gain");
    expect(normalize(gain?.querySelector(".yui-gain__label")?.textContent)).toBe(
      "Mouth opening size",
    );
    expect(normalize(gain?.querySelector(".yui-gain__value")?.textContent)).toBe("2×");
    const labels = [...advanced.querySelectorAll(".yui-row__label")].map((el) =>
      normalize(el.textContent),
    );
    expect(labels).toEqual([
      "Show her using tools",
      "Emotion marks",
      "Tape her mouth when muted",
      "Launch entrance",
      "Power saving when idle",
    ]);

    const slider = advanced.querySelector<HTMLInputElement>(".yui-lipsync-gain__slider input")!;
    act(() => {
      fireEvent.change(slider, { target: { value: "3" } });
    });
    expect(normalize(gain?.querySelector(".yui-gain__value")?.textContent)).toBe("3×");
    expect(onGainPreview).toHaveBeenCalled();
  });

  /** Builds a Movement tab whose mouth preview is a spy. */
  function builtGainPreview() {
    act(() => {
      for (const qc of built.splice(0)) qc.dispose();
    });
    const onGainPreview = vi.fn();
    const onGainPreviewEnd = vi.fn();
    const builtTab = buildMovement({ onGainPreview, onGainPreviewEnd });
    return { ...builtTab, onGainPreview, onGainPreviewEnd };
  }

  it("tells the cut sentences in its group help", async () => {
    const { panel, advanced } = buildMovement();
    const openHelp = async (title: string): Promise<string> => {
      const help = panel.querySelector<HTMLButtonElement>(`[aria-label="About ${title}"]`);
      expect(help).not.toBeNull();
      if (help) {
        fireEvent.click(help);
        await settle();
      }
      const text = normalize(
        document.querySelector<HTMLElement>(".yui-toggletip__text")?.textContent,
      );
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      await settle();
      return text;
    };

    expect(await openHelp("When alone")).toContain(
      "react when you change her controls, or wear tape on her mouth when her voice cannot speak",
    );
    expect(await openHelp("When alone")).toContain(
      "Ordinary fullscreen apps and games keep her on screen.",
    );
    expect(await openHelp("Bubble")).toContain(
      "it shows if the voice fails, or the reply has a link or an action",
    );
    fireEvent.click(advanced.querySelector("summary")!);
    expect(await openHelp("Expression and motion")).toContain(
      "While she uses tools, panels circle her and she works on them.",
    );
    expect(await openHelp("Don't disturb")).toContain("30fps");
  });

  it("names presentations in the When alone help only where that row shows", async () => {
    const { panel } = buildMovement({ windows: false });
    const help = panel.querySelector<HTMLButtonElement>('[aria-label="About When alone"]');
    expect(help).not.toBeNull();
    if (help) {
      fireEvent.click(help);
      await settle();
    }
    const text = normalize(
      document.querySelector<HTMLElement>(".yui-toggletip__text")?.textContent,
    );
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await settle();

    expect(text).toContain("react when you change her controls");
    expect(text).not.toContain("presentation mode");
  });

  it("opens the closed Advanced and Playful row from search and from a focus link", () => {
    const { panel, advanced, qc } = buildMovement();
    const input = qc.el.querySelector<HTMLInputElement>(".yui-search__input")!;
    act(() => {
      fireEvent.change(input, { target: { value: "excluded" } });
    });
    expect(panel.hidden).toBe(false);
    expect(advanced.open).toBe(false);
    const playful = disclosureByLabel(panel, "Playful reactions");
    expect(detailsOf(playful)?.open).toBe(true);

    act(() => {
      fireEvent.change(input, { target: { value: "" } });
    });
    expect(detailsOf(playful)?.open).toBe(false);

    const field = panel.querySelector<HTMLInputElement>('input[aria-label="Excluded app name"]');
    openAndFocus(field);
    expect(detailsOf(playful)?.open).toBe(true);
    expect(document.activeElement).toBe(field);
  });

  it.each([
    ["denied", false, 1],
    ["granted", false, 0],
    ["not_needed", true, 0],
  ] as const)("turning on Push other apps' windows when %s (windows=%s) asks %d time(s)", async (state, windows, asks) => {
    const windowMovePermission = {
      read: vi.fn(async () => state),
      request: vi.fn(async () => {}),
      openSettings: vi.fn(),
    };
    const { panel, windowPushOtherAppsSettings } = buildMovement({
      windows,
      windowMovePermission,
    });
    const row = disclosureByLabel(panel, "Playful reactions");
    expect(row).toBeDefined();
    if (!row) return;
    fireEvent.click(summaryOf(row)!);
    await settle();

    expect(windowMovePermission.request).not.toHaveBeenCalled();
    const sw = switchByLabel(row, "Push other apps' windows");
    expect(sw).toBeDefined();
    if (!sw) return;
    expect(sw.getAttribute("aria-checked")).toBe("false");

    sw.focus();
    fireEvent.click(sw);
    await settle();

    expect(windowPushOtherAppsSettings.get().enabled).toBe(true);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(windowMovePermission.request).toHaveBeenCalledTimes(asks);
    expect(document.activeElement).toBe(sw);
  });

  it("still asks when the window takes focus while turning on reads the permission", async () => {
    const windowMovePermission = {
      read: vi.fn(async () => "denied" as const),
      request: vi.fn(async () => {}),
      openSettings: vi.fn(),
    };
    const { panel } = buildMovement({ windows: false, windowMovePermission });
    const row = disclosureByLabel(panel, "Playful reactions");
    fireEvent.click(summaryOf(row)!);
    await settle();

    fireEvent.click(switchByLabel(row!, "Push other apps' windows")!);
    window.dispatchEvent(new Event("focus"));
    await settle();

    expect(windowMovePermission.request).toHaveBeenCalledTimes(1);
  });

  it("shows the trouble line and Needs attention while denied, and clears both after focus sees permission", async () => {
    let state: "denied" | "granted" = "denied";
    const windowMovePermission = {
      read: vi.fn(async () => state),
      request: vi.fn(async () => {}),
      openSettings: vi.fn(),
    };
    const { panel } = buildMovement({ windows: false, windowMovePermission });
    const row = disclosureByLabel(panel, "Playful reactions");
    expect(row).toBeDefined();
    if (!row) return;
    fireEvent.click(summaryOf(row)!);

    const sw = switchByLabel(row, "Push other apps' windows");
    fireEvent.click(sw!);
    await settle();

    expect(disclosureValue(row)).toBe("Needs attention");
    expect(normalize(row.querySelector('[role="alert"]')?.textContent)).toBe(
      "Not allowed by macOS",
    );
    const help = row.querySelector<HTMLButtonElement>('[aria-label="About Not allowed by macOS"]');
    expect(help).not.toBeNull();
    if (help) {
      fireEvent.click(help);
      await settle();
      expect(normalize(document.querySelector(".yui-toggletip__text")?.textContent)).toBe(
        "Turn YUI on under Accessibility. If it is already on, remove it from the list and add it again.",
      );
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      await settle();
    }

    // Focusing while still denied re-reads without asking again.
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(disclosureValue(row)).toBe("Needs attention");
    expect(windowMovePermission.request).toHaveBeenCalledTimes(1);

    state = "granted";
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(disclosureValue(row)).toBe("None");
    expect(row.querySelector('[role="alert"]')).toBeNull();
    expect(sw?.getAttribute("aria-checked")).toBe("true");
  });

  it("opens System Settings when the trouble line link is clicked", async () => {
    const windowMovePermission = {
      read: vi.fn(async () => "denied" as const),
      request: vi.fn(async () => {}),
      openSettings: vi.fn(),
    };
    const { panel } = buildMovement({
      windows: false,
      windowPushOtherAppsSettings: createFlagSettings(true),
      windowMovePermission,
    });
    const row = disclosureByLabel(panel, "Playful reactions");
    expect(row).toBeDefined();
    if (!row) return;
    fireEvent.click(summaryOf(row)!);
    await settle();

    const link = [...row.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => normalize(b.textContent) === "Open System Settings",
    );
    expect(link).toBeDefined();
    if (!link) return;

    fireEvent.click(link);
    expect(windowMovePermission.openSettings).toHaveBeenCalledTimes(1);
    expect(windowMovePermission.request).not.toHaveBeenCalled();
  });

  it("drops the trouble line and Needs attention when Push other apps' windows is turned off", async () => {
    const windowPushOtherAppsSettings = createFlagSettings(true);
    const windowMovePermission = {
      read: vi.fn(async () => "denied" as const),
      request: vi.fn(async () => {}),
      openSettings: vi.fn(),
    };
    const { panel } = buildMovement({
      windows: false,
      windowPushOtherAppsSettings,
      windowMovePermission,
    });
    const row = disclosureByLabel(panel, "Playful reactions");
    expect(row).toBeDefined();
    if (!row) return;
    fireEvent.click(summaryOf(row)!);
    await settle();

    expect(disclosureValue(row)).toBe("Needs attention");
    expect(row.querySelector('[role="alert"]')).not.toBeNull();

    const sw = switchByLabel(row, "Push other apps' windows");
    fireEvent.click(sw!);
    await settle();

    expect(windowPushOtherAppsSettings.get().enabled).toBe(false);
    expect(row.querySelector('[role="alert"]')).toBeNull();
    expect(disclosureValue(row)).toBe("None");
    expect(windowMovePermission.request).not.toHaveBeenCalled();
  });

  it.each([
    [
      false,
      "When you leave the computer alone for a moment, she may push another app's window aside, and it stays there. She leaves fullscreen windows and excluded apps alone.",
    ],
    [
      true,
      "When you leave the computer alone for a moment, she may push another app's window aside, and it stays there. She leaves fullscreen windows and excluded apps alone. Windows of apps run as administrator can't be moved.",
    ],
  ] as const)("shows the switch help for windows=%s", async (windows, expected) => {
    const { panel } = buildMovement({ windows });
    const row = disclosureByLabel(panel, "Playful reactions");
    expect(row).toBeDefined();
    if (!row) return;
    fireEvent.click(summaryOf(row)!);

    const help = row.querySelector<HTMLButtonElement>(
      '[aria-label="About Push other apps\' windows"]',
    );
    expect(help).not.toBeNull();
    if (!help) return;

    fireEvent.click(help);
    await settle();
    expect(normalize(document.querySelector(".yui-toggletip__text")?.textContent)).toBe(expected);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await settle();
  });
});
