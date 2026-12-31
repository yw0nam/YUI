// @vitest-environment jsdom
// Settings panel layout: a source row dims while its switch is off, and the Talk first tab's rate-limit caps.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentNotifySettings } from "../../../settings/backend/agent-notify-settings";
import { createGuardrailsSettings } from "../../../settings/backend/guardrails-settings";
import { createScreenKnobSettings } from "../../../settings/capture/screen-settings";
import { createFlagSettings } from "../../../settings/persisted-store";
import { createPresenceStore, createProactiveGapStore } from "../../../settings/settings-stores";
import { createThreadReactionThresholdsSettings } from "../../../settings/threads/thread-reaction-thresholds-settings";
import { createThreadTurnsSettings } from "../../../settings/threads/thread-turns-settings";
import { setLocale } from "../../../ui/i18n";
import { createQuickControls } from "./quick-controls";
import { defaultQcArgs, makeSpeakerSelection, makeVrmSelection } from "./test-helpers";

const inMemoryValueStorage = () => {
  let value: { value: number } | null = null;
  return {
    load: () => value,
    save: (next: { value: number }) => {
      value = next;
    },
  };
};

const inMemoryPresenceStore = () => createPresenceStore(inMemoryValueStorage());

const inMemoryProactiveGapStore = () => createProactiveGapStore(inMemoryValueStorage());

const SCREEN_DEFAULTS = {
  prev_dwell_ms: 600_000,
  settle_ms: 90_000,
  long_session_ms: 2_700_000,
};

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("createQuickControls — Talk first tab layout", () => {
  let mount: HTMLElement;

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    mount = document.createElement("div");
    document.body.appendChild(mount);
    try {
      globalThis.localStorage?.clear();
    } catch {
      /* Ignore environments without localStorage */
    }
    setLocale("en");
  });

  afterEach(() => {
    document.body.innerHTML = "";
    setLocale("en");
    vi.restoreAllMocks();
  });

  function buildQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    return createQuickControls({
      ...defaultQcArgs(mount),
      vrmSelection: makeVrmSelection(),
      speakerSelection: makeSpeakerSelection(),
      ...extra,
    });
  }

  // ── Source groups and Advanced ───────────────────────────────────────────

  function buildProactiveQc() {
    const agentNotifySettings = createAgentNotifySettings();
    agentNotifySettings.setEnabled(true);
    const qc = buildQc({
      screenSettings: createFlagSettings(true),
      screenKnobSettings: createScreenKnobSettings(),
      getScreenDefaults: () => SCREEN_DEFAULTS,
      agentNotifySettings,
      threadTurnsSettings: createThreadTurnsSettings(),
      threadReactionsSettings: createFlagSettings(true),
      threadReactionThresholdsSettings: createThreadReactionThresholdsSettings(),
      presenceSettings: inMemoryPresenceStore(),
      proactiveGapSettings: inMemoryProactiveGapStore(),
      rateLimitSettings: createGuardrailsSettings(),
    });
    qc.open({ page: "talk" });
    return { qc, panel: qc.el.querySelector<HTMLElement>("#yui-panel-talk")! };
  }

  it("marks a source's row off while its switch is off and keeps the switch live", () => {
    const { qc, panel } = buildProactiveQc();
    const toggle = panel.querySelector<HTMLButtonElement>(".yui-screen-switch")!;
    const row = toggle.closest(".yui-disclosure-row")!;
    expect(row.hasAttribute("data-off")).toBe(false);

    act(() => toggle.click());
    expect(row.hasAttribute("data-off")).toBe(true);

    act(() => toggle.click());
    expect(row.hasAttribute("data-off")).toBe(false);
    qc.dispose();
  });

  // ── Rate-limit caps ───────────────────────────────────────────────────────

  const RATE_LIMIT_DEFAULTS = {
    tier2_max: 24,
    urgent_max: 120,
    addressed_chain_max: 2,
  };

  function buildRateQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    const rateLimitSettings = createGuardrailsSettings();
    return {
      rateLimitSettings,
      qc: buildQc({
        rateLimitSettings,
        getRateLimitDefaults: () => RATE_LIMIT_DEFAULTS,
        ...extra,
      }),
    };
  }

  it("shows the chain cap's config default while no cap is overridden", () => {
    const { qc } = buildRateQc();
    qc.open();
    expect(qc.el.querySelector<HTMLInputElement>("#yui-rate-addressed")!.value).toBe("2");
    qc.dispose();
  });

  it("commits the chain cap on blur", () => {
    const { rateLimitSettings, qc } = buildRateQc();
    qc.open();
    const input = qc.el.querySelector<HTMLInputElement>("#yui-rate-addressed");
    expect(input).not.toBeNull();
    if (!input) return;
    act(() => input.focus());
    fireEvent.change(input, { target: { value: "5" } });
    act(() => input.blur());
    expect(rateLimitSettings.get().addressed_chain_max).toBe(5);
    qc.dispose();
  });
});
