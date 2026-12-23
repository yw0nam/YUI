// @vitest-environment jsdom
// Settings panel layout, section placement, segment sizing and screenshot hints.

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { AvatarOption } from "../../../config/validators/avatar/types";
import type { createVrmSelection } from "../../../io/assets/vrm-selection";
import { createChatHistoryStore } from "../../../io/chat/conversation/chat-history-store";
import { createSessionDiagnosticsStore } from "../../../io/chat/conversation/session-diagnostics";
import type {
  createSpeakerSelection,
  SpeakerOption,
} from "../../../io/voice/voices/speaker-selection";
import type { PickedVoiceImport } from "../../../io/voice/voices/voice-import-flow";
import { createBasePaceSettings } from "../../../settings/active-hours/base-pace-settings";
import { createBubbleDisplaySettings } from "../../../settings/appearance/bubble-display-settings";
import { createLipsyncSettings } from "../../../settings/avatar/lipsync-settings";
import { createAgentNotifySettings } from "../../../settings/backend/agent-notify-settings";
import { createAgentSettings } from "../../../settings/backend/agent-settings";
import { createEndpointsSettings } from "../../../settings/backend/endpoints-settings";
import { createGuardrailsSettings } from "../../../settings/backend/guardrails-settings";
import { createScreenKnobSettings } from "../../../settings/capture/screen-settings";
import { createScreenshotSettings } from "../../../settings/capture/screenshot-settings";
import { createProactiveSettings } from "../../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../../settings/cues/schedule-settings";
import { createMessageWindowSettings } from "../../../settings/panels/message-window-settings";
import { createFlagSettings } from "../../../settings/persisted-store";
import { createPetWindows } from "../../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../../settings/preset/preset-registry";
import { createRelationsStore } from "../../../settings/relations/relations-store";
import { createPresenceStore, createProactiveGapStore } from "../../../settings/settings-stores";
import { createThreadReactionThresholdsSettings } from "../../../settings/threads/thread-reaction-thresholds-settings";
import { createThreadTurnsSettings } from "../../../settings/threads/thread-turns-settings";
import { createFillerSettings } from "../../../settings/voice/filler-settings";
import { setLocale, t } from "../../../ui/i18n";
import { createQuickControls } from "./quick-controls";
import {
  defaultQcArgs,
  inMemoryAgentStorage,
  makeSpeakerSelection,
  makeVrmSelection,
} from "./test-helpers";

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

describe("createQuickControls — settings layout", () => {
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
    setLocale("en");
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  // Every optional section wired in, so the whole panel renders.
  function buildFullQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    return createQuickControls({
      ...defaultQcArgs(mount),
      fillerSettings: createFillerSettings(),
      onResetViewpoint: vi.fn(),
      screenSettings: createFlagSettings(false),
      screenKnobSettings: createScreenKnobSettings(),
      rateLimitSettings: createGuardrailsSettings(),
      sessionDiagnostics: createSessionDiagnosticsStore(),
      ...extra,
    });
  }

  function panel(qc: ReturnType<typeof createQuickControls>, tab: string): HTMLElement {
    return qc.el.querySelector<HTMLElement>(`#yui-panel-${tab}`)!;
  }

  // Every page lists its sections in rail order; a marker is one element each section renders.
  const PAGES: readonly (readonly [string, string, readonly string[]])[] = [
    [
      "conn",
      "connection",
      [
        '.yui-setup__choice [role="radio"]',
        ".yui-conn-hand > summary",
        '.yui-conn-hand [data-svc="chat"] [data-ep-field="chat_model"]',
        ".yui-conn-hand .yui-effort-seg",
      ],
    ],
    [
      "voice",
      "voice",
      [
        ".yui-voice-server #yui-voice-step-key",
        '.yui-voice-server details [data-svc="tts"] .yui-tts-provider',
        ".yui-tts-switch",
        ".yui-spks",
        ".yui-filler",
        ".yui-message-window-switch",
      ],
    ],
    [
      "character",
      "character",
      [
        '[data-card-field="name"]',
        ".yui-vrms",
        '[data-card-field="description"]',
        ".yui-relations__rows",
        ".yui-chars__row",
        ".yui-preset-manage",
        ".yui-unified-switch",
        ".yui-one-voice-switch",
        ".yui-relations-switch",
        ".yui-card-switch",
        '[data-card-field="first_mes"]',
        '[data-card-field="mes_example"]',
        ".yui-card-import",
        ".yui-viewpoint-reset",
        ".yui-message-window-switch",
      ],
    ],
    ["hist", "general", [".yui-hist__action", ".yui-session"]],
    [
      "listening",
      "voice",
      [
        ".yui-voice-switch",
        '[data-svc="stt"] [data-ep-field="stt_base_url"]',
        "#yui-sttkey-input",
        ".yui-vad__slider",
        ".yui-bargein-switch",
        ".yui-bubble-display",
        ".yui-reading",
      ],
    ],
    [
      "perms",
      "connection",
      [".yui-screenshot-switch", ".yui-monitors", ".yui-screenshot-requests-switch"],
    ],
    [
      "react",
      "talk",
      [
        ".yui-base-pace-seg",
        ".yui-day",
        ".yui-cue-list .yui-num-input",
        ".yui-cue-list .yui-time-input",
        ".yui-screen-switch",
        ".yui-thread-reactions-switch",
        ".yui-reaction-thresholds-count-seg",
        ".yui-agentnotify-switch",
        ".yui-threadturns-seg",
        "#yui-agent-port",
        "#yui-ingress-url",
        ".yui-wf-empty + .yui-row--action > .yui-btn",
        "#yui-pacer-gap",
        "#yui-presence",
        "#yui-rate-tier2",
        "#yui-rate-urgent",
      ],
    ],
    [
      "motion",
      "movement",
      [
        ".yui-lipsync-gain__slider",
        ".yui-gaze-switch",
        ".yui-climb-switch",
        ".yui-fall-switch",
        ".yui-entrance-switch",
        ".yui-idle-throttle-switch",
      ],
    ],
    [
      "general",
      "general",
      ["[data-guide]", ".yui-help-replay", ".yui-lang-seg", ".yui-theme-seg", "#yui-user-name"],
    ],
  ];

  it.each(PAGES)("the %s page holds its sections in order", (_page, tab, markers) => {
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    const registry = createPresetRegistry();
    const qc = buildFullQc({
      transcript: createChatHistoryStore(),
      presetRegistry: registry,
      petWindows: createPetWindows(),
      relationsStore: createRelationsStore({ storage: { load: () => ({}), save: () => {} } }),
      unifiedChatSwitch: createFlagSettings(false),
      oneVoiceSettings: createFlagSettings(true),
      ttsSettings: createFlagSettings(true),
      gazeSettings: createFlagSettings(true),
      climbSettings: createFlagSettings(true),
      fallSettings: createFlagSettings(true),
      entranceSettings: createFlagSettings(true),
      agentNotifySettings: createAgentNotifySettings(),
      threadTurnsSettings: createThreadTurnsSettings(),
      threadReactionsSettings: createFlagSettings(true),
      threadReactionThresholdsSettings: createThreadReactionThresholdsSettings(),
      basePaceSettings: createBasePaceSettings(),
      presenceSettings: inMemoryPresenceStore(),
      proactiveGapSettings: inMemoryProactiveGapStore(),
      messageWindowSettings: createMessageWindowSettings(),
      bubbleDisplaySettings: createBubbleDisplaySettings(),
      onGuide: vi.fn(),
      onReplayFirstConversation: vi.fn(),
    });
    qc.open();
    expect(qc.el.querySelectorAll(".yui-tabs__tab")).toHaveLength(6);

    const el = panel(qc, tab);
    const nodes = Array.from(el.querySelectorAll("*"));
    const at = (sel: string): number => nodes.indexOf(el.querySelector(sel)!);
    const present = markers.filter((sel) => el.querySelector(sel));
    expect([...present].sort((a, b) => at(a) - at(b))).toEqual(markers);

    qc.dispose();
    delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("renders the Unified chat row on a WebSocket preset", () => {
    const endpointsSettings = createEndpointsSettings();
    endpointsSettings.set({ chat_api: "websocket" });
    const qc = buildFullQc({ endpointsSettings, unifiedChatSwitch: createFlagSettings(false) });
    qc.open({ page: "character" });

    const row = panel(qc, "character").querySelector(".yui-unified-switch");
    expect(row?.closest("[hidden]")).toBeNull();
    expect(row?.closest("[role=tabpanel]")?.id).toBe("yui-panel-character");

    qc.dispose();
  });

  it("renders no <details> except the pages' disclosures and each tab's own Advanced", () => {
    const qc = buildFullQc();
    qc.open();

    const details = Array.from(qc.el.querySelectorAll("details")).map((d) => [
      d.closest(".yui-tabpanel")?.id,
      d.classList.contains("yui-fold")
        ? "fold"
        : d.classList.contains("yui-tabadvanced__fold")
          ? "advanced"
          : d.classList.contains("yui-more")
            ? "more"
            : d.parentElement?.classList.contains("yui-disclosure-row")
              ? "row"
              : "",
    ]);
    expect(details).toEqual([
      ["yui-panel-talk", "fold"],
      ["yui-panel-talk", "fold"],
      ["yui-panel-talk", "fold"],
      ["yui-panel-talk", "more"],
      ["yui-panel-talk", "advanced"],
      ["yui-panel-voice", "more"],
      ["yui-panel-voice", "more"],
      ["yui-panel-voice", "advanced"],
      ["yui-panel-character", "row"],
      ["yui-panel-character", "row"],
      ["yui-panel-character", "row"],
      ["yui-panel-character", "advanced"],
      ["yui-panel-character", "row"],
      ["yui-panel-character", "row"],
      ["yui-panel-movement", "advanced"],
      ["yui-panel-connection", "more"],
      ["yui-panel-connection", "advanced"],
      ["yui-panel-general", "advanced"],
    ]);

    qc.dispose();
  });

  it("sizes a segment by its options — three buttons, no sliding indicator", () => {
    const qc = buildFullQc();
    qc.open();

    const seg = qc.el.querySelector<HTMLElement>(".yui-lang-seg")!;
    expect(seg.querySelectorAll(".yui-seg__btn")).toHaveLength(3);
    expect(qc.el.querySelector(".yui-seg__ind")).toBeNull();

    qc.dispose();
  });

  it("shows the screenshot row's on/off hint as its sub text and no footer", () => {
    const settings = createScreenshotSettings({ storage: { load: () => null, save: () => {} } });
    const qc = buildFullQc({ settings });
    qc.open();

    const sw = qc.el.querySelector<HTMLButtonElement>(".yui-screenshot-switch")!;
    const sub = sw.closest(".yui-row")!.querySelector(".yui-row__sub")!;
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(sub.textContent).toBe(t("screenshot.foot_off"));

    act(() => settings.setEnabled(true));
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(sub.textContent).toBe(t("screenshot.foot_on"));
    expect(qc.el.querySelector(".yui-quick__foot")).toBeNull();

    qc.dispose();
  });
});

describe("createQuickControls — proactive tab layout", () => {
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
    setLocale("ko");
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function buildQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    return createQuickControls({ ...defaultQcArgs(mount), ...extra });
  }

  // ── Tab identity ──────────────────────────────────────────────────────────

  it("names the talk tab 말걸기", () => {
    const qc = buildQc();
    qc.open();
    const tab = qc.el.querySelector<HTMLButtonElement>("#yui-tab-talk");
    expect(tab?.getAttribute("aria-label")).toBe("말걸기");
    expect(tab?.hasAttribute("title")).toBe(false);
    qc.dispose();
  });

  it("opens the Character tab from the Active hours link under How often she speaks up", () => {
    const qc = buildQc({ basePaceSettings: createBasePaceSettings() });
    qc.open({ page: "talk" });
    expect(qc.selectedTab()).toBe("talk");

    act(() => within(qc.el).getByRole("button", { name: "페르소나 › 활동 시간" }).click());

    expect(qc.selectedTab()).toBe("character");
    qc.dispose();
  });
});

describe("createQuickControls — Reactions tab layout", () => {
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

  it("renders the talk tab button (#yui-tab-talk)", () => {
    const qc = buildQc();
    qc.open();
    const tab = qc.el.querySelector<HTMLButtonElement>("#yui-tab-talk");
    expect(tab).not.toBeNull();
    expect(tab!.getAttribute("role")).toBe("tab");
    expect(tab!.getAttribute("aria-controls")).toBe("yui-panel-talk");
    expect(tab!.getAttribute("aria-label")).toBe("Talk first");
    qc.dispose();
  });

  it("renders #yui-panel-talk as a tabpanel, hidden until selected", () => {
    const qc = buildQc();
    qc.open();
    const panel = qc.el.querySelector<HTMLElement>("#yui-panel-talk");
    expect(panel).not.toBeNull();
    expect(panel!.getAttribute("role")).toBe("tabpanel");
    expect(panel!.getAttribute("aria-labelledby")).toBe("yui-tab-talk");
    expect(panel!.hidden).toBe(false);
    qc.dispose();
  });

  it("agentNotify switch lives inside #yui-panel-talk, not #yui-panel-general", () => {
    const qc = buildQc({ agentNotifySettings: createAgentNotifySettings() });
    qc.open();
    const talkPanel = qc.el.querySelector<HTMLElement>("#yui-panel-talk");
    const generalPanel = qc.el.querySelector<HTMLElement>("#yui-panel-general");
    const agentNotifySwitch = qc.el.querySelector(".yui-agentnotify-switch");
    expect(agentNotifySwitch).not.toBeNull();
    expect(talkPanel?.contains(agentNotifySwitch)).toBe(true);
    expect(generalPanel?.contains(agentNotifySwitch)).toBe(false);
    qc.dispose();
  });

  it("renders #yui-presence inside #yui-panel-talk when presenceSettings is provided", () => {
    const presenceSettings = inMemoryPresenceStore();
    const qc = buildQc({ presenceSettings });
    qc.open();
    const presenceInput = qc.el.querySelector<HTMLInputElement>("#yui-presence");
    expect(presenceInput).not.toBeNull();
    const talkPanel = qc.el.querySelector<HTMLElement>("#yui-panel-talk");
    expect(talkPanel?.contains(presenceInput)).toBe(true);
    qc.dispose();
  });

  it("renders #yui-pacer-gap inside #yui-panel-talk when proactiveGapSettings is provided", () => {
    const proactiveGapSettings = inMemoryProactiveGapStore();
    const qc = buildQc({ proactiveGapSettings });
    qc.open();
    const input = qc.el.querySelector<HTMLInputElement>("#yui-pacer-gap");
    expect(input).not.toBeNull();
    expect(qc.el.querySelector<HTMLElement>("#yui-panel-talk")?.contains(input)).toBe(true);
    qc.dispose();
  });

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

  it("groups each source as its switch row over a folded disclosure with a summary", () => {
    const { qc, panel } = buildProactiveQc();

    const groups = [...panel.querySelectorAll(".yui-group")].filter((g) =>
      g.querySelector(":scope > details"),
    );
    expect(
      groups.map((g) => {
        const fold = g.querySelector<HTMLDetailsElement>(":scope > details")!;
        return [
          g.querySelector(":scope > .yui-row .yui-row__label")?.textContent?.trim(),
          fold.querySelector("summary > span:not(.yui-fold__aside)")?.textContent,
          fold.querySelector(".yui-fold__aside")?.textContent,
          fold.open,
        ];
      }),
    ).toEqual([
      ["Quiet for a while", "Check-ins", "5 · 10 · 30 min", false],
      ["Scheduled greetings", "Greeting times", "09:00 · 12:00 · 18:00 · 23:00", false],
      ["Screen changes", "Timing", "10 min · 90 s · 45 min", false],
      ["Thread reactions", "When she steps in", "3 waiting · 10 min", false],
      ["External signals", "Thread turns, port and address", "8770", false],
    ]);
    expect(groups[0].querySelectorAll("details [data-testid='cue-row']")).toHaveLength(3);
    qc.dispose();
  });

  it("dims a source's fold while its switch is off and keeps the switch live", () => {
    const { qc, panel } = buildProactiveQc();
    const toggle = panel.querySelector<HTMLButtonElement>(".yui-screen-switch")!;
    const fold = toggle.closest(".yui-group")?.querySelector(":scope > details");
    expect(fold?.classList.contains("yui-fold--off")).toBe(false);

    act(() => toggle.click());
    expect(fold?.classList.contains("yui-fold--off")).toBe(true);

    act(() => toggle.click());
    expect(fold?.classList.contains("yui-fold--off")).toBe(false);
    qc.dispose();
  });

  it("reads a switched-off group as off: its summary says Off and it carries no off line", () => {
    const { qc, panel } = buildProactiveQc();
    const toggle = panel.querySelector<HTMLButtonElement>(".yui-screen-switch")!;
    const fold = toggle.closest(".yui-group")!.querySelector(":scope > details")!;
    const shown = (sel: string) =>
      [...fold.querySelectorAll<HTMLElement>(sel)]
        .filter((el) => !el.closest("[hidden]"))
        .map((el) => el.textContent);

    act(() => toggle.click());
    expect(shown("summary .yui-fold__aside")).toEqual(["Off"]);
    expect(fold.querySelector(".yui-fold__off")).toBeNull();

    act(() => toggle.click());
    expect(shown("summary .yui-fold__aside")).toEqual(["10 min · 90 s · 45 min"]);
    qc.dispose();
  });

  it("folds Advanced by default and holds the wait, presence and hourly limits in order", () => {
    const { qc, panel } = buildProactiveQc();
    const advanced = [...panel.querySelectorAll("details")].find(
      (d) => d.querySelector(":scope > summary")?.textContent?.trim() === "Advanced",
    );

    expect(advanced?.open).toBe(false);
    expect(
      [...(advanced?.querySelectorAll(".yui-row__label") ?? [])].map((l) => l.textContent),
    ).toEqual([
      "Wait after a conversation",
      "Present when idle for",
      "Times she speaks up per hour",
      "Urgent signal turns per hour",
    ]);
    const wait = panel.querySelector("#yui-pacer-gap")!.closest(".yui-row")!;
    expect([...wait.querySelectorAll(".yui-row__sub")].map((s) => s.textContent)).toEqual([
      "How long she waits after any conversation before speaking up on her own. Normal uses this; Less and More scale it.",
      "0 lets every source speak up without waiting.",
    ]);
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

  describe("Together", () => {
    it("shows the chain cap's config default while no cap is overridden", () => {
      const { qc } = buildRateQc();
      qc.open();
      expect(qc.el.querySelector<HTMLInputElement>("#yui-rate-addressed")!.value).toBe("2");
      qc.dispose();
    });

    it("commits the chain cap on blur on the Together page", () => {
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
});

describe("createQuickControls — cue-list tab layout", () => {
  let mount: HTMLElement;
  let onGainPreview: Mock<(mouthOpen: number) => void>;
  let onGainPreviewEnd: Mock<() => void>;
  let lipsync: ReturnType<typeof createLipsyncSettings>;
  let agentSettings: ReturnType<typeof createAgentSettings>;
  let endpointsSettings: ReturnType<typeof createEndpointsSettings>;
  let proactiveSettings: ReturnType<typeof createProactiveSettings>;
  let scheduleSettings: ReturnType<typeof createScheduleSettings>;
  let vrmSelection: ReturnType<typeof createVrmSelection>;
  let swapVrm: Mock<(option: AvatarOption) => Promise<void>>;
  let importVrm: Mock<() => Promise<void>>;
  let removeUserVrm: Mock<(id: string) => Promise<void>>;
  let speakerSelection: ReturnType<typeof createSpeakerSelection>;
  let swapSpeaker: Mock<(option: SpeakerOption) => Promise<void>>;
  let refreshSpeaker: Mock<(option: SpeakerOption) => Promise<void>>;
  let pickVoiceImport: Mock<() => Promise<PickedVoiceImport | null>>;
  let commitVoiceImport: Mock<(stagedId: string, name: string) => Promise<void>>;
  let removeVoice: Mock<(id: string) => Promise<void>>;

  beforeEach(() => {
    mount = document.createElement("div");
    document.body.appendChild(mount);

    onGainPreview = vi.fn<(mouthOpen: number) => void>();
    onGainPreviewEnd = vi.fn<() => void>();
    lipsync = createLipsyncSettings();
    agentSettings = createAgentSettings({ storage: inMemoryAgentStorage() });
    endpointsSettings = createEndpointsSettings();
    proactiveSettings = createProactiveSettings();
    scheduleSettings = createScheduleSettings();
    vrmSelection = makeVrmSelection();
    // default fake: commit the store on success (mirrors the real settings-window impl)
    swapVrm = vi.fn<(option: AvatarOption) => Promise<void>>(async (option) => {
      vrmSelection.select(option.id);
    });
    importVrm = vi.fn<() => Promise<void>>(async () => {});
    removeUserVrm = vi.fn<(id: string) => Promise<void>>(async () => {});
    speakerSelection = makeSpeakerSelection();
    // default fake: commit the store on success (mirrors the real settings-window impl)
    swapSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(async (option) => {
      speakerSelection.select(option.id);
    });
    // refresh is server-side only — default fake resolves without touching the store.
    refreshSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(async () => {});
    pickVoiceImport = vi.fn<() => Promise<PickedVoiceImport | null>>(async () => null);
    commitVoiceImport = vi.fn<(stagedId: string, name: string) => Promise<void>>(async () => {});
    removeVoice = vi.fn<(id: string) => Promise<void>>(async () => {});
    try {
      globalThis.localStorage?.clear();
    } catch {
      /* Ignore environments without localStorage */
    }
    // Existing assertions pin Korean copy/selectors; render the panel in ko.
    setLocale("ko");
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function buildQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    return createQuickControls({
      ...defaultQcArgs(mount),
      lipsync,
      onGainPreview,
      onGainPreviewEnd,
      agentSettings,
      endpointsSettings,
      proactiveSettings,
      scheduleSettings,
      vrmSelection,
      swapVrm,
      importVrm,
      removeUserVrm,
      speakerSelection,
      swapSpeaker,
      refreshSpeaker,
      pickVoiceImport,
      commitVoiceImport,
      removeVoice,
      ...extra,
    });
  }

  it("mounts both cue-list sections in the proactive tab", () => {
    const qc = buildQc();
    qc.open();

    // Both section titles are present in the proactive panel
    const titles = Array.from(
      qc.el.querySelectorAll<HTMLElement>("#yui-panel-talk [data-testid='cue-list-title']"),
    ).map((el) => el.textContent?.trim() ?? "");
    expect(titles).toContain("시간대 인사");
    expect(titles).toContain("한동안 조용할 때");

    // Cue rows from default store data are rendered
    const cueRows = qc.el.querySelectorAll("#yui-panel-talk [data-testid='cue-row']");
    expect(cueRows.length).toBeGreaterThan(0);

    qc.dispose();
  });
});
