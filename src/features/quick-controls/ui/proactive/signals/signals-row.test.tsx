// @vitest-environment jsdom
// Signals from other programs at the panel's public entry: the switch row, the port, the URL and teardown.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentNotifySettings } from "../../../../../settings/backend/agent-notify-settings";
import { createWorkflowSettings } from "../../../../../settings/backend/workflow-settings";
import { createScreenKnobSettings } from "../../../../../settings/capture/screen-settings";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import { createThreadReactionThresholdsSettings } from "../../../../../settings/threads/thread-reaction-thresholds-settings";
import { createThreadTurnsSettings } from "../../../../../settings/threads/thread-turns-settings";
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
    agentNotifySettings?: ReturnType<typeof createAgentNotifySettings>;
    threadTurnsSettings?: ReturnType<typeof createThreadTurnsSettings>;
    workflowSettings?: ReturnType<typeof createWorkflowSettings>;
    screenSettings?: ReturnType<typeof createFlagSettings>;
    boundId?: string | null;
  } = {},
) {
  const mount = document.body.firstElementChild as HTMLElement;
  const agentNotifySettings = options.agentNotifySettings ?? createAgentNotifySettings();
  const threadTurnsSettings = options.threadTurnsSettings ?? createThreadTurnsSettings();
  const workflowSettings = options.workflowSettings ?? createWorkflowSettings();
  const screenSettings = options.screenSettings ?? createFlagSettings(true);
  qc = createQuickControls({
    ...defaultQcArgs(mount),
    agentNotifySettings,
    threadTurnsSettings,
    workflowSettings,
    threadReactionsSettings: createFlagSettings(true),
    threadReactionThresholdsSettings: createThreadReactionThresholdsSettings(),
    screenSettings,
    screenKnobSettings: createScreenKnobSettings(),
    getScreenDefaults: () => ({
      prev_dwell_ms: 600_000,
      settle_ms: 90_000,
      long_session_ms: 2_700_000,
    }),
    boundId: options.boundId ?? null,
  });
  qc.open({ page: "talk" });
  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-talk")!;
  const fold = panel.querySelector<HTMLDetailsElement>("details.yui-tabadvanced__fold")!;
  fold.querySelector("summary")?.click();
  const row = [...panel.querySelectorAll<HTMLElement>(".yui-disclosure-row")].find(
    (el) =>
      normalize(el.querySelector(".yui-disclosure-row__head .yui-row__label")?.textContent) ===
      "Signals from other programs",
  );
  if (!row) throw new Error("Signals from other programs row not found");
  row.querySelector("summary")?.click();
  const port = () => row.querySelector<HTMLInputElement>("#yui-agent-port");
  return {
    panel,
    row,
    port,
    agentNotifySettings,
    threadTurnsSettings,
    workflowSettings,
    screenSettings,
  };
}

function typeAndBlur(input: HTMLInputElement | null, value: string) {
  if (!input) throw new Error("agent port input not found");
  act(() => input.focus());
  fireEvent.change(input, { target: { value } });
  act(() => input.blur());
}

describe("Signals from other programs", () => {
  it("renders the When group's switch rows in order and flips the screen switch", () => {
    const { panel, screenSettings } = build();
    const group = [...panel.querySelectorAll<HTMLElement>(".yui-tabgroup")].find(
      (el) =>
        normalize(el.querySelector(".yui-tabgroup__title")?.textContent) === "When she speaks up",
    );
    if (!group) throw new Error("When she speaks up group not found");
    const switches = [
      ...group.querySelectorAll<HTMLButtonElement>(
        ":scope > .yui-group > .yui-disclosure-row > .yui-disclosure-row__switch [role=switch]",
      ),
    ];
    expect(switches.map((sw) => sw.getAttribute("aria-label"))).toEqual([
      "Greetings",
      "Quiet for a while",
      "On app switches and long stretches",
      "Sit on Threads when they pile up",
    ]);
    expect(switches.map((sw) => sw.getAttribute("aria-checked"))).toEqual([
      "true",
      "true",
      "true",
      "true",
    ]);
    expect(
      group.querySelectorAll(":scope > .yui-group > .yui-disclosure-row .yui-row__sub"),
    ).toHaveLength(0);

    fireEvent.click(switches[2]!);
    expect(screenSettings.get().enabled).toBe(false);
    expect(switches[2]!.getAttribute("aria-checked")).toBe("false");
  });

  it("keeps the port editable and the thread turns held while signals are off", () => {
    const { row, port } = build();
    expect(row.querySelector(".yui-agentnotify-switch")?.getAttribute("aria-checked")).toBe(
      "false",
    );
    expect(port()?.disabled).toBe(false);
    const turns = [
      ...row.querySelectorAll<HTMLButtonElement>(".yui-threadturns-seg .yui-seg__btn"),
    ];
    expect(turns.map((b) => b.disabled)).toEqual([true, true, true]);
    expect(normalize(row.textContent)).toContain(
      "Turn on Signals from other programs to use this.",
    );
  });

  it.each([
    null,
    "abc12345",
  ] as const)("shows this window's ingress URL (%s) and updates the stored port", (boundId) => {
    const { row, agentNotifySettings } = build({ boundId });
    const suffix = boundId ? `/presets/${boundId}/signals` : "/signals";

    expect(row.querySelector("#yui-ingress-url")?.textContent).toBe(
      `http://127.0.0.1:8770${suffix}`,
    );
    act(() => agentNotifySettings.setPort(9100));
    expect(row.querySelector("#yui-ingress-url")?.textContent).toBe(
      `http://127.0.0.1:9100${suffix}`,
    );
  });

  it("reflects an external port change", () => {
    const { port, agentNotifySettings } = build();

    act(() => agentNotifySettings.setPort(9100));

    expect(port()?.value).toBe("9100");
  });

  it("sets the port on change and snaps a rejected value back", () => {
    const { port, agentNotifySettings } = build();
    const setSpy = vi.spyOn(agentNotifySettings, "setPort");
    const input = port();

    expect(input?.value).toBe("8770");
    typeAndBlur(input, "9000");
    expect(setSpy).toHaveBeenCalledWith(9000);
    expect(input?.value).toBe("9000");

    typeAndBlur(input, "80"); // below the 1024 minimum
    expect(setSpy).toHaveBeenCalledWith(80);
    expect(agentNotifySettings.get().port).toBe(9000);
    expect(input?.value).toBe("9000");
  });

  it("steps the port by one on ArrowUp and by ten with Shift", () => {
    const { port, agentNotifySettings } = build();
    const input = port();

    if (!input) throw new Error("agent port input not found");
    act(() => input.focus());
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(agentNotifySettings.get().port).toBe(8771);

    fireEvent.keyDown(input, { key: "ArrowUp", shiftKey: true });
    expect(agentNotifySettings.get().port).toBe(8781);
  });

  it("releases every agent-port and thread-turns subscription on dispose", () => {
    const agentNotifySettings = createAgentNotifySettings();
    const threadTurnsSettings = createThreadTurnsSettings();
    const counts = [agentNotifySettings, threadTurnsSettings].map(countSubscriptions);
    build({ agentNotifySettings, threadTurnsSettings });

    act(() => qc?.dispose());
    qc = undefined;

    for (const { taken, released } of counts) {
      expect(taken).toBeGreaterThan(0);
      expect(released).toBe(taken);
    }
  });

  it("releases the workflow store on dispose", () => {
    const workflowSettings = createWorkflowSettings();
    const counts = countSubscriptions(workflowSettings);
    build({ workflowSettings });
    expect(counts.taken).toBeGreaterThan(0);

    act(() => qc?.dispose());
    qc = undefined;

    expect(counts.released).toBe(counts.taken);
  });
});
