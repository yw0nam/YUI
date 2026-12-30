// @vitest-environment jsdom
// The Talk first tab at the panel's public entry: its rows at rest, the rows that open in place,
// values that update on a closed row, its state rows, and focus into a closed row.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PersonaConfig } from "../../../../../config/validators/persona/types";
import { EMPTY_CARD } from "../../../../../config/validators/persona/types";
import { createActiveHoursSettings } from "../../../../../settings/active-hours/active-hours-settings";
import { createBasePaceSettings } from "../../../../../settings/active-hours/base-pace-settings";
import { createAgentNotifySettings } from "../../../../../settings/backend/agent-notify-settings";
import { createGuardrailsSettings } from "../../../../../settings/backend/guardrails-settings";
import { createWorkflowSettings } from "../../../../../settings/backend/workflow-settings";
import { createScreenKnobSettings } from "../../../../../settings/capture/screen-settings";
import { createProactiveSettings } from "../../../../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../../../../settings/cues/schedule-settings";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import { createPresetRegistry } from "../../../../../settings/preset/preset-registry";
import {
  createPresenceStore,
  createProactiveGapStore,
} from "../../../../../settings/settings-stores";
import { createThreadReactionThresholdsSettings } from "../../../../../settings/threads/thread-reaction-thresholds-settings";
import { createThreadTurnsSettings } from "../../../../../settings/threads/thread-turns-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs, stubClipboard } from "../../test-helpers";
import { openAndFocus } from "../open-and-focus";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCREEN_DEFAULTS = {
  prev_dwell_ms: 600_000,
  settle_ms: 90_000,
  long_session_ms: 2_700_000,
};
const RATE_DEFAULTS = { tier2_max: 24, urgent_max: 120, addressed_chain_max: 2 };
const CARD_SPANS = [
  { start: "08:00", end: "12:00", pace: "low" as const },
  { start: "12:00", end: "22:00", pace: "normal" as const },
  { start: "22:00", end: "03:00", pace: "high" as const },
];
const persona: PersonaConfig = {
  framing: { en: "f", ja: "f", ko: "f" },
  user_fallback: { en: "User", ja: "ユーザー", ko: "사용자" },
  cards: {
    en: { ...EMPTY_CARD, name: "Yui", extensions: { yui: { active_hours: CARD_SPANS } } },
    ja: { ...EMPTY_CARD, name: "Yui", extensions: { yui: { active_hours: CARD_SPANS } } },
    ko: { ...EMPTY_CARD, name: "Yui", extensions: { yui: { active_hours: CARD_SPANS } } },
  },
};

const memoryValueStorage = () => {
  let value: { value: number } | null = null;
  return {
    load: () => value,
    save: (next: { value: number }) => {
      value = next;
    },
  };
};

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
      const strip = el.querySelector<HTMLElement>(".yui-day");
      const label = strip
        ? (strip.getAttribute("aria-label") ?? "")
        : (el.querySelector(".yui-row__label")?.textContent ?? "");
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

const switchOf = (row: HTMLElement | undefined): HTMLButtonElement | undefined =>
  row?.querySelector<HTMLButtonElement>('[role="switch"]') ?? undefined;

const button = (root: ParentNode, name: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => normalize(b.textContent) === name || b.getAttribute("aria-label") === name,
  );

const cell = (root: ParentNode, name: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll<HTMLButtonElement>(".yui-seg__btn")].find(
    (b) => normalize(b.textContent) === name,
  );

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

describe("createQuickControls — Talk first tab", () => {
  let mount: HTMLElement;
  let basePaceSettings: ReturnType<typeof createBasePaceSettings>;
  let activeHoursSettings: ReturnType<typeof createActiveHoursSettings>;
  let screenSettings: ReturnType<typeof createFlagSettings>;
  let screenKnobSettings: ReturnType<typeof createScreenKnobSettings>;
  let agentNotifySettings: ReturnType<typeof createAgentNotifySettings>;
  let threadTurnsSettings: ReturnType<typeof createThreadTurnsSettings>;
  let threadReactionsSettings: ReturnType<typeof createFlagSettings>;
  let threadReactionThresholdsSettings: ReturnType<typeof createThreadReactionThresholdsSettings>;
  let proactiveGapSettings: ReturnType<typeof createProactiveGapStore>;
  let presenceSettings: ReturnType<typeof createPresenceStore>;
  let rateLimitSettings: ReturnType<typeof createGuardrailsSettings>;
  let workflowSettings: ReturnType<typeof createWorkflowSettings>;
  let scheduleSettings: ReturnType<typeof createScheduleSettings>;
  let proactiveSettings: ReturnType<typeof createProactiveSettings>;
  let qc: ReturnType<typeof createQuickControls>;
  let clipboard: ReturnType<typeof stubClipboard>;

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    localStorage.clear();
    localStorage.setItem(
      "yui.presets",
      JSON.stringify({ active: "mio", list: [{ id: "mio", name: "Mio" }] }),
    );
    setLocale("en");
    mount = document.body.appendChild(document.createElement("div"));
    clipboard = stubClipboard();
    basePaceSettings = createBasePaceSettings();
    activeHoursSettings = createActiveHoursSettings({
      storage: { load: () => null, save() {} },
    });
    screenSettings = createFlagSettings(true);
    screenKnobSettings = createScreenKnobSettings();
    agentNotifySettings = createAgentNotifySettings();
    threadTurnsSettings = createThreadTurnsSettings();
    threadReactionsSettings = createFlagSettings(true);
    threadReactionThresholdsSettings = createThreadReactionThresholdsSettings();
    proactiveGapSettings = createProactiveGapStore(memoryValueStorage());
    presenceSettings = createPresenceStore(memoryValueStorage());
    rateLimitSettings = createGuardrailsSettings();
    workflowSettings = createWorkflowSettings();
    scheduleSettings = createScheduleSettings({ locale: "en" });
    proactiveSettings = createProactiveSettings({ locale: "en" });
    qc = createQuickControls({
      ...defaultQcArgs(mount),
      basePaceSettings,
      activeHoursSettings,
      scheduleSettings,
      proactiveSettings,
      screenSettings,
      screenKnobSettings,
      getScreenDefaults: () => SCREEN_DEFAULTS,
      agentNotifySettings,
      threadTurnsSettings,
      threadReactionsSettings,
      threadReactionThresholdsSettings,
      proactiveGapSettings,
      presenceSettings,
      rateLimitSettings,
      getRateLimitDefaults: () => RATE_DEFAULTS,
      workflowSettings,
      presetRegistry: createPresetRegistry(),
      getPersona: () => persona,
    });
    qc.open({ page: "talk" });
  });

  afterEach(() => {
    act(() => qc.dispose());
    document.body.innerHTML = "";
    localStorage.clear();
    vi.restoreAllMocks();
  });

  const panel = (): HTMLElement => qc.el.querySelector<HTMLElement>("#yui-panel-talk")!;
  const advanced = (): HTMLDetailsElement =>
    panel().querySelector<HTMLDetailsElement>("details.yui-tabadvanced__fold")!;

  it("shows the Talk rows and their values at rest", () => {
    expect(restRows(panel())).toEqual([
      "How often she speaks up",
      "Normal",
      "Mio's day",
      "Applies to Mio only",
      "Active hours Change",
      "When she speaks up",
      "Greetings 09:00 · 12:00 · 18:00 · 23:00",
      "Quiet for a while 5 · 10 · 30 min",
      "On app switches and long stretches",
      "Sit on Threads when they pile up 3 · 10 min",
    ]);
  });

  it("writes the base pace from its segment under the group heading", () => {
    expect(panel().querySelector(".yui-tabgroup > .yui-base-pace-seg")).not.toBeNull();
    const more = cell(panel(), "More");
    expect(more).toBeDefined();
    if (!more) return;
    fireEvent.click(more);
    expect(basePaceSettings.get()).toEqual({ pace: "high" });
    expect(cell(panel(), "More")?.getAttribute("aria-checked")).toBe("true");
  });

  it("opens the day row in place with the span editor and redraws the strip on a changed span", () => {
    const row = panel().querySelector<HTMLElement>(".yui-day-row");
    expect(row).not.toBeNull();
    if (!row) return;
    expect(detailsOf(row)?.open).toBe(false);
    fireEvent.click(summaryOf(row)!);
    expect(detailsOf(row)?.open).toBe(true);
    const spans = row.querySelectorAll<HTMLElement>(".yui-hours__span");
    expect(spans).toHaveLength(3);
    const reset = button(row, "Reset to default");
    expect(reset?.hidden).toBe(true);

    fireEvent.change(spans[0]!.querySelectorAll<HTMLInputElement>(".yui-time-input")[1]!, {
      target: { value: "18:00" },
    });
    expect(activeHoursSettings.get().spans).toEqual([
      { start: "08:00", end: "18:00", pace: "low" },
      { start: "12:00", end: "22:00", pace: "normal" },
      { start: "22:00", end: "03:00", pace: "high" },
    ]);
    expect(
      [...panel().querySelectorAll<HTMLElement>(".yui-day__run")].map((el) => el.textContent),
    ).toEqual(["More", "Normal", "Less", "Normal", "More"]);
    expect(button(row, "Reset to default")?.hidden).toBe(false);
  });

  it("opens Greetings in place with its entries and moved notes; the switch flips without opening", () => {
    const row = disclosureByLabel(panel(), "Greetings");
    expect(row).toBeDefined();
    if (!row) return;
    const sw = switchOf(row);
    expect(sw?.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw!);
    expect(scheduleSettings.get().enabled).toBe(false);
    expect(detailsOf(row)?.open).toBe(false);
    expect(disclosureValue(row)).toBe("Off");
    fireEvent.click(sw!);

    fireEvent.click(summaryOf(row)!);
    expect(detailsOf(row)?.open).toBe(true);
    expect(row.querySelectorAll("[data-testid='cue-row']")).toHaveLength(4);
    expect(normalize(row.querySelector(".yui-disclosure-row__body")?.textContent)).toContain(
      "Greets you first if you're at your desk at the set time",
    );
    expect(normalize(row.querySelector(".yui-disclosure-row__body")?.textContent)).toContain(
      "Also says the day's first hello when you sit down.",
    );
    expect(normalize(row.querySelector(".yui-disclosure-row__body")?.textContent)).toContain(
      "Scheduled greetings keep their times at every pace.",
    );

    act(() => scheduleSettings.addCue());
    expect(disclosureValue(row)).toBe("09:00 · 12:00 · 18:00 · 23:00 · 12:00");
  });

  it("opens Quiet for a while in place; a check-in added updates the value on the closed row", () => {
    const row = disclosureByLabel(panel(), "Quiet for a while");
    expect(row).toBeDefined();
    if (!row) return;
    const sw = switchOf(row);
    expect(sw?.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw!);
    expect(proactiveSettings.get().enabled).toBe(false);
    expect(detailsOf(row)?.open).toBe(false);
    expect(disclosureValue(row)).toBe("Off");
    fireEvent.click(sw!);

    fireEvent.click(summaryOf(row)!);
    expect(detailsOf(row)?.open).toBe(true);
    const body = row.querySelector(".yui-disclosure-row__body")!;
    expect(body.querySelectorAll("[data-testid='cue-row']")).toHaveLength(3);
    expect(button(body, "Add check-in")).toBeDefined();
    fireEvent.click(button(body, "Add check-in")!);
    expect(proactiveSettings.get().entries).toHaveLength(4);
    expect(disclosureValue(row)).toBe("5 · 10 · 30 · 10 min");
    act(() => {
      proactiveSettings.addCue();
    });
    expect(disclosureValue(row)).toBe("5 · 10 · 30 · 10 · 10 min");
    expect(row.querySelectorAll("[data-testid='cue-row']")).toHaveLength(5);
  });

  it("opens Screen changes in place with the three renaming knobs and commits an edit", () => {
    const row = disclosureByLabel(panel(), "On app switches and long stretches");
    expect(row).toBeDefined();
    if (!row) return;
    expect(disclosureValue(row)).toBe("");
    fireEvent.click(summaryOf(row)!);
    const labels = [...row.querySelectorAll(".yui-disclosure-row__body .yui-row__label")].map(
      (el) => normalize(el.textContent),
    );
    expect(labels).toEqual([
      "Leaving an app used for",
      "Ignore glances under",
      "Long stretch after",
    ]);
    const settle = row.querySelector<HTMLInputElement>("#yui-screen-settle");
    expect(settle?.value).toBe("90");
    act(() => settle?.focus());
    fireEvent.change(settle!, { target: { value: "30" } });
    act(() => settle?.blur());
    expect(screenKnobSettings.get().settle_ms).toBe(30_000);
  });

  it("opens Thread reactions in place; a threshold change shows on the closed row", () => {
    const row = disclosureByLabel(panel(), "Sit on Threads when they pile up");
    expect(row).toBeDefined();
    if (!row) return;
    fireEvent.click(summaryOf(row)!);
    expect(detailsOf(row)?.open).toBe(true);
    const countSeg = row.querySelector<HTMLElement>(".yui-reaction-thresholds-count-seg");
    expect(countSeg).not.toBeNull();
    expect(
      [...(countSeg?.querySelectorAll<HTMLElement>(".yui-seg__btn") ?? [])].map((b) =>
        normalize(b.textContent),
      ),
    ).toEqual(["Off", "2", "3", "5"]);
    const five = cell(countSeg!, "5");
    expect(five).toBeDefined();
    if (!five) return;
    fireEvent.click(five);
    expect(threadReactionThresholdsSettings.get()).toEqual({ count: 5, wait_min: 10 });
    expect(disclosureValue(row)).toBe("5 · 10 min");
  });

  it("opens Signals from other programs with Thread turns, the port, and the URL copy", () => {
    act(() => {
      agentNotifySettings.setEnabled(true);
    });
    fireEvent.click(advanced().querySelector("summary")!);
    const row = disclosureByLabel(panel(), "Signals from other programs");
    expect(row).toBeDefined();
    if (!row) return;
    fireEvent.click(summaryOf(row)!);
    expect(detailsOf(row)?.open).toBe(true);
    expect(row.querySelector<HTMLInputElement>("#yui-agent-port")?.value).toBe("8770");
    expect(row.querySelector("#yui-ingress-url")?.textContent).toBe(
      "http://127.0.0.1:8770/signals",
    );
    const copy = button(row, "Copy");
    expect(copy).toBeDefined();
    act(() => copy?.click());
    expect(clipboard.writes).toEqual(["http://127.0.0.1:8770/signals"]);

    const turns = disclosureByLabel(row, "Tell her about Threads");
    expect(turns).toBeDefined();
    if (!turns) return;
    expect(disclosureValue(turns)).toBe("Off");
    fireEvent.click(summaryOf(turns)!);
    const notable = cell(turns, "When it needs you or fails");
    expect(notable).toBeDefined();
    if (!notable) return;
    fireEvent.click(notable);
    expect(threadTurnsSettings.get().level).toBe("notable");
    expect(disclosureValue(turns)).toBe("When it needs you or fails");
  });

  it("disables Thread turns with its reason while signals from other programs are off", () => {
    fireEvent.click(advanced().querySelector("summary")!);
    const row = disclosureByLabel(panel(), "Signals from other programs");
    expect(row).toBeDefined();
    if (!row) return;
    fireEvent.click(summaryOf(row)!);
    const turns = disclosureByLabel(row, "Tell her about Threads");
    expect(turns).toBeDefined();
    if (!turns) return;
    fireEvent.click(summaryOf(turns)!);
    const cells = [
      ...(turns.querySelectorAll<HTMLButtonElement>(".yui-threadturns-seg .yui-seg__btn") ?? []),
    ];
    expect(cells.map((b) => b.disabled)).toEqual([true, true, true]);
    expect(normalize(turns.textContent)).toContain(
      "Turn on Signals from other programs to use this.",
    );

    act(() => agentNotifySettings.setEnabled(true));
    const after = [
      ...(turns.querySelectorAll<HTMLButtonElement>(".yui-threadturns-seg .yui-seg__btn") ?? []),
    ];
    expect(after.map((b) => b.disabled)).toEqual([false, false, false]);
  });

  it("shows the restart hint only after the port or presence changes", () => {
    fireEvent.click(advanced().querySelector("summary")!);
    const signals = disclosureByLabel(panel(), "Signals from other programs");
    expect(signals).toBeDefined();
    if (!signals) return;
    fireEvent.click(summaryOf(signals)!);
    expect(normalize(signals.textContent)).not.toContain("Restart the app to apply this change");
    const presenceRow = panel()
      .querySelector<HTMLInputElement>("#yui-presence")
      ?.closest<HTMLElement>(".yui-row");
    expect(presenceRow).toBeTruthy();
    if (!presenceRow) return;
    expect(normalize(presenceRow.textContent)).not.toContain(
      "Restart the app to apply this change",
    );

    const port = signals.querySelector<HTMLInputElement>("#yui-agent-port")!;
    act(() => port.focus());
    fireEvent.change(port, { target: { value: "9000" } });
    act(() => port.blur());
    expect(normalize(signals.textContent)).toContain("Restart the app to apply this change");
    expect(normalize(presenceRow.textContent)).not.toContain(
      "Restart the app to apply this change",
    );

    const presence = panel().querySelector<HTMLInputElement>("#yui-presence")!;
    act(() => presence.focus());
    fireEvent.change(presence, { target: { value: "300" } });
    act(() => presence.blur());
    expect(normalize(presenceRow.textContent)).toContain("Restart the app to apply this change");
    expect(presenceSettings.get().value).toBe(300_000);
  });

  it("opens Workflows in place, shows None at rest, a saved entry as the value, and the URL error row", () => {
    fireEvent.click(advanced().querySelector("summary")!);
    const row = disclosureByLabel(panel(), "Workflows");
    expect(row).toBeDefined();
    if (!row) return;
    expect(disclosureValue(row)).toBe("None");
    fireEvent.click(summaryOf(row)!);
    const open = button(row, "Add workflow");
    expect(open).toBeDefined();
    if (!open) return;
    fireEvent.click(open);
    const url = row.querySelector<HTMLInputElement>("#yui-wf-url");
    expect(url).not.toBeNull();
    if (!url) return;
    fireEvent.change(url, { target: { value: "not-a-url" } });
    expect(url.closest(".yui-row")?.classList.contains("is-invalid")).toBe(true);
    expect(normalize(row.querySelector(".yui-input-row__error")?.textContent)).toBe(
      "Enter a valid URL, e.g. https://example.com/hook",
    );

    act(() => {
      workflowSettings.addWorkflow({ label: "Morning digest", url: "https://example.com/hook" });
    });
    expect(disclosureValue(row)).toBe("Morning digest");
  });

  it("counts the Advanced rows and opens them, and a closed row's field can be opened and focused", () => {
    expect(normalize(advanced().querySelector("summary")?.textContent)).toBe("Advanced · 7");
    expect(advanced().open).toBe(false);
    fireEvent.click(advanced().querySelector("summary")!);
    expect(advanced().open).toBe(true);
    expect(
      [...panel().querySelectorAll(".yui-tabgroup__title")].map((el) => normalize(el.textContent)),
    ).toEqual([
      "How often she speaks up",
      "Mio's day",
      "When she speaks up",
      "Counts and pauses",
      "Signals from other programs",
    ]);
    const counts = panel()
      .querySelectorAll<HTMLElement>(".yui-tabgroup")[3]!
      .querySelectorAll<HTMLElement>(".yui-row__label");
    expect([...counts].map((el) => normalize(el.textContent))).toEqual([
      "Wait after a conversation",
      "Treat me as present for",
      "Max times she speaks up per hour",
      "Max urgent signal turns per hour",
      "Max replies between characters",
    ]);

    const closed = disclosureByLabel(panel(), "Signals from other programs");
    expect(detailsOf(closed)?.open).toBe(false);
    const port = panel().querySelector<HTMLInputElement>("#yui-agent-port");
    openAndFocus(port);
    expect(detailsOf(closed)?.open).toBe(true);
    expect(document.activeElement).toBe(port);
  });

  it("moves the cut sentences into the group help and the greeting row", async () => {
    const openHelp = async (title: string): Promise<string> => {
      const help = panel().querySelector<HTMLButtonElement>(`[aria-label="About ${title}"]`);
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

    expect(await openHelp("When she speaks up")).toContain(
      'Whether your screen is sent follows "Send my screen with every message" on Connection. She stays quiet during Rest and Focus.',
    );
    expect(await openHelp("When she speaks up")).toContain(
      "Tapping the Threads chip also seats her on the Threads window.",
    );
    expect(await openHelp("Mio's day")).toContain("Replies only: she does not speak up first.");
    fireEvent.click(advanced().querySelector("summary")!);
    expect(await openHelp("Counts and pauses")).toContain(
      "0 lets every source speak up without waiting.",
    );
    expect(await openHelp("Counts and pauses")).toContain(
      "The hourly limit counts greetings, quiet stretches, app switches and long stretches, signals, and replies to other characters together.",
    );
    expect(await openHelp("Counts and pauses")).toContain(
      "Replies between characters are counted in a row, per character, until you speak again.",
    );
    expect(await openHelp("Signals from other programs")).toContain(
      "another program on this machine sends a signal",
    );
    expect(await openHelp("Signals from other programs")).toContain(
      "▶ triggers it, and the first run also tests the connection.",
    );
  });

  it("finds a row by its new name and opens the closed Advanced and row from search", () => {
    const input = qc.el.querySelector<HTMLInputElement>(".yui-search__input")!;
    act(() => {
      fireEvent.change(input, { target: { value: "pile up" } });
    });
    expect(panel().hidden).toBe(false);
    expect(panel().querySelectorAll(".is-match").length).toBe(1);
    expect(advanced().open).toBe(false);

    act(() => {
      fireEvent.change(input, { target: { value: "port" } });
    });
    expect(panel().hidden).toBe(false);
    expect(advanced().open).toBe(true);
    const signals = disclosureByLabel(panel(), "Signals from other programs");
    expect(detailsOf(signals)?.open).toBe(true);
  });
});
