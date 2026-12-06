// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { AvatarOption } from "../../../../../config/validators/avatar/types";
import type { createVrmSelection } from "../../../../../io/assets/vrm-selection";
import type {
  createSpeakerSelection,
  SpeakerOption,
} from "../../../../../io/voice/voices/speaker-selection";
import type { PickedVoiceImport } from "../../../../../io/voice/voices/voice-import-flow";
import { createLipsyncSettings } from "../../../../../settings/avatar/lipsync-settings";
import { createAgentSettings } from "../../../../../settings/backend/agent-settings";
import { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { createProactiveSettings } from "../../../../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../../../../settings/cues/schedule-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import {
  defaultQcArgs,
  inMemoryAgentStorage,
  makeSpeakerSelection,
  makeVrmSelection,
} from "../../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const qcs: ReturnType<typeof createQuickControls>[] = [];

afterEach(() => {
  act(() => {
    for (const qc of qcs.splice(0)) qc.dispose();
  });
  document.body.innerHTML = "";
});

describe("createQuickControls — viewpoint row", () => {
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
      // Ignore environments without localStorage
    }
    // Existing assertions pin Korean copy/selectors; render the panel in ko.
    setLocale("ko");
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function buildQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    const qc = createQuickControls({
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
    qcs.push(qc);
    return qc;
  }

  // ── viewpoint reset (camera orbit) ─────────────────────────────────────────

  it("renders the viewpoint reset button only when onResetViewpoint is provided", () => {
    const without = buildQc();
    act(() => without.open());
    expect(without.el.querySelector(".yui-viewpoint-reset")).toBeNull();
    // Two connected panels repeat every id, and jsdom resolves a `#id` lookup to the first panel.
    qcs.splice(qcs.indexOf(without), 1);
    act(() => without.dispose());

    const withReset = buildQc({ onResetViewpoint: vi.fn() });
    act(() => withReset.open());
    expect(withReset.el.querySelector(".yui-viewpoint-reset")).not.toBeNull();
  });

  it("clicking the viewpoint reset button invokes onResetViewpoint", () => {
    const onResetViewpoint = vi.fn();
    const qc = buildQc({ onResetViewpoint });
    act(() => qc.open());

    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-viewpoint-reset")!.click());
    expect(onResetViewpoint).toHaveBeenCalledOnce();
  });
});
