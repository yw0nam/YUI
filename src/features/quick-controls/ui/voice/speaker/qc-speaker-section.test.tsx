// @vitest-environment jsdom
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { AvatarOption } from "../../../../../config/validators/avatar/types";
import { voiceIdFromName } from "../../../../../io/assets/safe-id";
import type { createVrmSelection } from "../../../../../io/assets/vrm-selection";
import {
  createSpeakerSelection,
  type SpeakerOption,
} from "../../../../../io/voice/voices/speaker-selection";
import { VoiceUploadError } from "../../../../../io/voice/voices/tts-voices";
import type { PickedVoiceImport } from "../../../../../io/voice/voices/voice-import-flow";
import type { FileDropEvent } from "../../../../../io/window/file-drop/file-drop";
import { createLipsyncSettings } from "../../../../../settings/avatar/lipsync-settings";
import { createAgentSettings } from "../../../../../settings/backend/agent-settings";
import { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { createProactiveSettings } from "../../../../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../../../../settings/cues/schedule-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import {
  defaultQcArgs,
  hoverTip,
  inMemoryAgentStorage,
  keyboardFocus,
  makeSpeakerSelection,
  makeVrmSelection,
  shownTip,
  USER_VOICE,
} from "../../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const qcs: ReturnType<typeof createQuickControls>[] = [];

afterEach(() => {
  act(() => {
    for (const qc of qcs.splice(0)) qc.dispose();
  });
  document.body.innerHTML = "";
  document.body.removeAttribute("tabindex");
});

describe("createQuickControls — speaker section", () => {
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
  let dropVoiceImport: Mock<() => Promise<PickedVoiceImport | null>>;
  let commitVoiceImport: Mock<(stagedId: string, name: string) => Promise<void>>;
  let removeVoice: Mock<(id: string) => Promise<void>>;

  /** A pending pick whose discard is observable. */
  const stagedPick = (stagedId: string, seedName: string): PickedVoiceImport => ({
    stagedId,
    seedName,
    requiresConsentId: false,
    importIdFromName: voiceIdFromName,
    isIdBlocked: () => false,
    discard: vi.fn(async () => {}),
  });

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
      act(() => speakerSelection.select(option.id));
    });
    // refresh is server-side only — default fake resolves without touching the store.
    refreshSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(async () => {});
    pickVoiceImport = vi.fn<() => Promise<PickedVoiceImport | null>>(async () => null);
    dropVoiceImport = vi.fn<() => Promise<PickedVoiceImport | null>>(async () => null);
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
    vi.useRealTimers();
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
      dropVoiceImport,
      commitVoiceImport,
      removeVoice,
      ...extra,
    });
    qcs.push(qc);
    return qc;
  }

  // microtask flush — also declared in qc-vrm-section.test.ts; each split file needs its own copy.
  const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

  // ── Speaker section (PR-B B3) ───────────────────────────────────────────────

  it("stages an audio drop only on Voice and waits for the consent recording ID", async () => {
    setLocale("en");
    const handlers = new Set<(event: FileDropEvent) => void>();
    dropVoiceImport.mockResolvedValue({
      ...stagedPick("staged", "Reader"),
      requiresConsentId: true,
    });
    const qc = buildQc({
      subscribeFileDrop: async (cb) => {
        handlers.add(cb);
        return () => {
          handlers.delete(cb);
        };
      },
    });
    const drop = () =>
      act(async () => {
        for (const handle of handlers) handle({ type: "drop", paths: ["reference.wav"] });
      });
    act(() => qc.open({ page: "character" }));
    await drop();
    expect(pickVoiceImport).not.toHaveBeenCalled();
    act(() => qc.open({ page: "voice" }));
    await drop();
    expect(dropVoiceImport).toHaveBeenCalledOnce();
    const form = qc.el.querySelector<HTMLFormElement>("form.yui-spk-import")!;
    const submit = form.querySelector<HTMLButtonElement>("[type=submit]")!;
    expect(submit.disabled).toBe(true);
    const consent = Array.from(form.querySelectorAll("label")).find(
      (l) => l.textContent === "Consent recording ID",
    )!.control!;
    act(() => fireEvent.change(consent, { target: { value: "  " } }));
    expect(submit.disabled).toBe(true);
    act(() => fireEvent.change(consent, { target: { value: "  speaker-recording  " } }));
    expect(submit.disabled).toBe(false);
    await act(async () => {
      submit.click();
    });
    expect(commitVoiceImport).toHaveBeenCalledWith("staged", "Reader", {
      consent: "  speaker-recording  ",
      refText: "",
    });
  });

  it("shows a refused upload's message and asks for fresh consent on the next import", async () => {
    setLocale("en");
    pickVoiceImport.mockResolvedValue({
      ...stagedPick("staged", "Reader"),
      requiresConsentId: true,
    });
    commitVoiceImport.mockRejectedValue(new VoiceUploadError(400, "Reference is too short."));
    const qc = buildQc();
    act(() => qc.open({ page: "voice" }));
    const add = qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!;
    act(() => add.click());
    await flush();
    const form = qc.el.querySelector<HTMLFormElement>("form.yui-spk-import")!;
    const consent = Array.from(form.querySelectorAll("label")).find(
      (label) => label.textContent === "Consent recording ID",
    )!.control!;
    act(() => fireEvent.change(consent, { target: { value: "speaker-recording" } }));
    await act(async () => form.querySelector<HTMLButtonElement>("[type=submit]")!.click());
    const notice = qc.el.querySelector<HTMLElement>(".yui-spk__import-error")!;
    expect(notice.hidden).toBe(false);
    expect(notice.textContent).toBe("Reference is too short.");
    expect(notice.querySelector('[data-icon="warn"]')?.getAttribute("width")).toBe("18");

    act(() => add.click());
    await flush();
    const nextForm = qc.el.querySelector<HTMLFormElement>("form.yui-spk-import")!;
    const nextConsent = Array.from(nextForm.querySelectorAll("label")).find(
      (label) => label.textContent === "Consent recording ID",
    )!.control as HTMLInputElement;
    expect(nextConsent.value).toBe("");
    expect(nextForm.querySelector<HTMLButtonElement>("[type=submit]")!.disabled).toBe(true);
    expect(notice.hidden).toBe(true);
  });

  it("renders one .yui-spk radio per speakerSelection.list() entry", () => {
    const qc = buildQc();
    act(() => qc.open());

    const group = qc.el.querySelector<HTMLElement>(".yui-spks[role=radiogroup]");
    expect(group).not.toBeNull();
    const rows = group!.querySelectorAll<HTMLElement>(".yui-spk[role=radio]");
    expect(rows).toHaveLength(3); // natsume · ayase · rena
    const names = Array.from(rows).map((r) => r.querySelector(".yui-spk__name")!.textContent);
    expect(names).toEqual(["Natsume", "Ayase", "Rena"]);
  });

  it("calls refreshVoiceList on panel open (server may come up after the app)", () => {
    const refreshVoiceList = vi.fn();
    const qc = buildQc({ refreshVoiceList });
    act(() => qc.open());

    expect(refreshVoiceList).toHaveBeenCalledOnce();
  });

  it("does not throw on open when refreshVoiceList is absent", () => {
    const qc = buildQc();
    expect(() => act(() => qc.open())).not.toThrow();
  });

  it("marks the active speaker row aria-checked and shows the '사용 중' badge", () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const active = rows.find((r) => r.getAttribute("aria-checked") === "true")!;
    expect(active.querySelector(".yui-spk__name")!.textContent).toBe("Natsume");
    expect(active.querySelector(".yui-spk__badge")!.textContent).toBe("사용 중");
    for (const r of rows) {
      if (r !== active) expect(r.querySelector(".yui-spk__badge")).toBeNull();
    }
  });

  it("roving tabindex: active speaker row tabindex=0, others -1", () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    expect(rows[0].tabIndex).toBe(0); // active (natsume)
    expect(rows[1].tabIndex).toBe(-1);
    expect(rows[2].tabIndex).toBe(-1);
  });

  it("clicking a non-active speaker row calls swapSpeaker with that option and shows loading", () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const ayase = rows[1];
    act(() => ayase.click());

    expect(swapSpeaker).toHaveBeenCalledOnce();
    expect(swapSpeaker.mock.calls[0][0]).toMatchObject({
      id: "ayase",
      ref_url: "/references/ayase.wav",
    });

    // loading reflected immediately (before the promise resolves)
    expect(ayase.getAttribute("aria-busy")).toBe("true");
    expect(ayase.querySelector(".yui-spk__hint")!.textContent).toContain("바꾸는 중");
    const group = qc.el.querySelector<HTMLElement>(".yui-spks")!;
    expect(group.getAttribute("aria-busy")).toBe("true");
    expect(group.classList.contains("is-swapping")).toBe(true);
  });

  it("on resolve the active tick + badge move to the new speaker row and loading clears", async () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    act(() => rows[1].click()); // Ayase
    await flush();

    const after = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const active = after.find((r) => r.getAttribute("aria-checked") === "true")!;
    expect(active.querySelector(".yui-spk__name")!.textContent).toBe("Ayase");
    expect(active.querySelector(".yui-spk__badge")!.textContent).toBe("사용 중");
    expect(qc.el.querySelector(".yui-spk[aria-busy=true]")).toBeNull();
    const group = qc.el.querySelector<HTMLElement>(".yui-spks")!;
    expect(group.getAttribute("aria-busy")).not.toBe("true");
    expect(group.classList.contains("is-swapping")).toBe(false);
    expect(speakerSelection.getActiveId()).toBe("ayase");
  });

  it("on reject shows the inline speaker error and leaves the active selection unchanged", async () => {
    swapSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(async () => {
      throw new Error("clone failed");
    });
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    act(() => rows[2].click()); // Rena
    await flush();

    const errorRow = qc.el.querySelector<HTMLElement>(".yui-spk.is-error")!;
    expect(errorRow.querySelector(".yui-spk__name")!.textContent).toBe("Rena");
    const errMsg = qc.el.querySelector(".yui-spk__error")!;
    expect(errMsg.textContent).toContain("불러오지 못했어요");
    expect(speakerSelection.getActiveId()).toBe("natsume");
    const after = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const active = after.find((r) => r.getAttribute("aria-checked") === "true")!;
    expect(active.querySelector(".yui-spk__name")!.textContent).toBe("Natsume");
    expect(qc.el.querySelector(".yui-spk[aria-busy=true]")).toBeNull();
  });

  it("clicking the already-active speaker row is a no-op (no swapSpeaker)", () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const active = rows.find((r) => r.getAttribute("aria-checked") === "true")!;
    act(() => active.click());

    expect(swapSpeaker).not.toHaveBeenCalled();
  });

  it("the speaker '파일에서 추가…' row is an enabled button and click invokes pickVoiceImport", () => {
    const qc = buildQc();
    act(() => qc.open());

    const add = qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!;
    expect(add.disabled).toBe(false);
    expect(add.getAttribute("role")).not.toBe("radio");
    expect(add.querySelector(".yui-spk__soon")).toBeNull(); // no "준비 중" chip anymore

    act(() => add.click());
    expect(pickVoiceImport).toHaveBeenCalledOnce();
    expect(swapSpeaker).not.toHaveBeenCalled();
  });

  it("with a provider that takes no uploaded voices, the add row is disabled and no row deletes or re-uploads", () => {
    speakerSelection = makeSpeakerSelection();
    speakerSelection.addUserOption(USER_VOICE);
    const qc = buildQc({ canManageVoices: () => false });
    act(() => qc.open());

    const add = qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!;
    expect(add.disabled).toBe(true);
    // Without is-ready the row takes the inert add-row look: muted label, no hover accent.
    expect(add.classList.contains("is-ready")).toBe(false);
    act(() => add.click());
    expect(pickVoiceImport).not.toHaveBeenCalled();
    expect(qc.el.querySelector(".yui-spk__remove")).toBeNull();
    expect(qc.el.querySelector(".yui-spk__refresh")).toBeNull();
  });

  it("with a provider whose upload names a new voice, user rows delete but never re-upload", () => {
    speakerSelection = makeSpeakerSelection();
    speakerSelection.addUserOption(USER_VOICE);
    const qc = buildQc({ canReuploadVoices: () => false });
    act(() => qc.open());

    const row = qc.el.querySelector<HTMLElement>(`.yui-spk[data-spk-id="${USER_VOICE.id}"]`)!;
    expect(row.querySelector(".yui-spk__remove")).not.toBeNull();
    expect(row.querySelector(".yui-spk__refresh")).toBeNull();
  });

  // ── Speaker: user (imported) voice management — mirrors the VRM section ──────

  function withUserVoice() {
    speakerSelection = makeSpeakerSelection();
    speakerSelection.addUserOption(USER_VOICE);
  }

  function userSpkRow(qc: { el: HTMLElement }): HTMLElement {
    return qc.el.querySelector<HTMLElement>(`.yui-spk[data-spk-id="${USER_VOICE.id}"]`)!;
  }

  it("renders a user voice row carrying rename + remove + audition controls", () => {
    withUserVoice();
    const qc = buildQc();
    act(() => qc.open());

    const row = userSpkRow(qc);
    expect(row).not.toBeNull();
    expect(row.tagName).toBe("DIV");
    expect(row.getAttribute("role")).toBe("radio");
    expect(row.querySelector(".yui-spk__name")!.textContent).toBe("내 목소리");
    expect(row.querySelector<HTMLButtonElement>(".yui-spk__rename")).not.toBeNull();
    expect(row.querySelector<HTMLButtonElement>(".yui-spk__remove")).not.toBeNull();
    expect(row.querySelector<HTMLButtonElement>(".yui-spk__preview")).not.toBeNull();
  });

  it("bundled speaker rows carry remove (server delete) but no rename", () => {
    withUserVoice();
    const qc = buildQc();
    act(() => qc.open());

    const natsume = qc.el.querySelector<HTMLElement>('.yui-spk[data-spk-id="natsume"]')!;
    expect(natsume.querySelector(".yui-spk__rename")).toBeNull();
    expect(natsume.querySelector(".yui-spk__remove")).not.toBeNull();
    // bundled still has refresh + preview
    expect(natsume.querySelector(".yui-spk__preview")).not.toBeNull();
  });

  it("trash on a bundled row deletes the server voice and drops the row", async () => {
    const qc = buildQc();
    act(() => qc.open());

    const row = () => qc.el.querySelector<HTMLElement>('.yui-spk[data-spk-id="natsume"]')!;
    act(() => row().querySelector<HTMLButtonElement>(".yui-spk__remove")!.click()); // arm
    act(() => row().querySelector<HTMLButtonElement>(".yui-spk__remove")!.click()); // confirm
    await flush();

    expect(removeVoice).toHaveBeenCalledWith("natsume");
    expect(speakerSelection.list().map((o) => o.id)).not.toContain("natsume");
    expect(qc.el.querySelector('.yui-spk[data-spk-id="natsume"]')).toBeNull();
  });

  it("removing the active bundled voice falls back to another option", async () => {
    const qc = buildQc();
    act(() => qc.open());
    expect(speakerSelection.getActiveId()).toBe("natsume");

    const row = () => qc.el.querySelector<HTMLElement>('.yui-spk[data-spk-id="natsume"]')!;
    act(() => row().querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    act(() => row().querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    await flush();

    expect(speakerSelection.getActiveId()).not.toBe("natsume");
  });

  it("pencil opens inline rename; Enter commits via renameUserOption", () => {
    withUserVoice();
    const qc = buildQc();
    act(() => qc.open());

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__rename")!.click());

    const row = userSpkRow(qc);
    expect(row.classList.contains("yui-spk--renaming")).toBe(true);
    const input = row.querySelector<HTMLInputElement>(".yui-ep-input")!;
    expect(input).not.toBeNull();
    expect(input.value).toBe("내 목소리");
    expect(row.querySelector(".yui-spk__rename-hint")).not.toBeNull();

    input.value = "새 목소리";
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));

    expect(speakerSelection.list().find((o) => o.id === "myvoice")!.label).toBe("새 목소리");
    expect(userSpkRow(qc).querySelector(".yui-ep-input")).toBeNull();
  });

  it("Esc cancels inline speaker rename without changing the label or closing the window", () => {
    withUserVoice();
    const onCloseWindow = vi.fn();
    const qc = buildQc({ onCloseWindow });
    act(() => qc.open());

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__rename")!.click());
    const input = userSpkRow(qc).querySelector<HTMLInputElement>(".yui-ep-input")!;
    input.value = "버려질 이름";
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

    expect(speakerSelection.list().find((o) => o.id === "myvoice")!.label).toBe("내 목소리");
    expect(userSpkRow(qc).querySelector(".yui-ep-input")).toBeNull();
    expect(onCloseWindow).not.toHaveBeenCalled();
  });

  it("trash removes the voice via injected removeVoice then store removeUserOption", async () => {
    withUserVoice();
    const qc = buildQc();
    act(() => qc.open());

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    expect(userSpkRow(qc).classList.contains("is-remove-armed")).toBe(true);
    expect(userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.textContent).toBe(
      "삭제할까요?",
    );
    expect(
      userSpkRow(qc)
        .querySelector<HTMLButtonElement>(".yui-spk__remove")!
        .getAttribute("aria-label"),
    ).toBe("삭제할까요? 내 목소리");
    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    await flush();

    expect(removeVoice).toHaveBeenCalledOnce();
    expect(removeVoice.mock.calls[0][0]).toBe("myvoice");
    expect(speakerSelection.list().map((o) => o.id)).not.toContain("myvoice");
    expect(qc.el.querySelector('.yui-spk[data-spk-id="myvoice"]')).toBeNull();
  });

  it("updates the armed delete tooltip and restores it when disarmed", () => {
    withUserVoice();
    const qc = buildQc();
    act(() => qc.open());

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    const remove = userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!;
    keyboardFocus(remove);
    expect(shownTip()).toBe("삭제할까요?");

    act(() => document.body.click());
    act(() => remove.blur());
    keyboardFocus(remove);
    expect(remove.getAttribute("aria-describedby")).toBe("yui-hint-tip");
    expect(shownTip()).toBe("삭제");
  });

  it("shows a tooltip for a row button replaced by a re-render", () => {
    vi.useFakeTimers();
    try {
      withUserVoice();
      const qc = buildQc();
      act(() => qc.open());

      const original = userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!;
      act(() => original.click());
      const rerendered = userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!;
      expect(rerendered.isSameNode(original)).toBe(false);

      hoverTip(rerendered);
      act(() => {
        vi.advanceTimersByTime(150);
      });
      expect(shownTip()).toBe("삭제할까요?");
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes a tooltip that was open across the click that arms and re-renders its anchor", () => {
    vi.useFakeTimers();
    try {
      withUserVoice();
      const qc = buildQc();
      act(() => qc.open());

      const remove = userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!;
      hoverTip(remove);
      act(() => {
        vi.advanceTimersByTime(150);
      });
      expect(shownTip()).toBe("삭제");

      act(() => remove.click());

      expect(shownTip()).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("refreshes an open delete tooltip when auto-disarm restores the action", () => {
    vi.useFakeTimers();
    try {
      withUserVoice();
      const qc = buildQc();
      act(() => qc.open());

      act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
      const remove = userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!;
      keyboardFocus(remove);
      expect(shownTip()).toBe("삭제할까요?");

      act(() => {
        vi.advanceTimersByTime(4000);
      });

      expect(remove.getAttribute("aria-describedby")).toBe("yui-hint-tip");
      expect(shownTip()).toBe("삭제");
    } finally {
      vi.useRealTimers();
    }
  });

  it("deletes the voice file BEFORE committing the store removal (no divergence ordering)", async () => {
    withUserVoice();
    let storeStillHadVoiceAtDelete: boolean | null = null;
    removeVoice = vi.fn<(id: string) => Promise<void>>(async () => {
      storeStillHadVoiceAtDelete = speakerSelection.list().some((o) => o.id === "myvoice");
    });
    const qc = buildQc();
    act(() => qc.open());

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    await flush();

    expect(storeStillHadVoiceAtDelete).toBe(true);
    expect(speakerSelection.list().map((o) => o.id)).not.toContain("myvoice");
  });

  it("keeps the voice in the store when the native file delete fails (no divergence)", async () => {
    withUserVoice();
    removeVoice = vi.fn<(id: string) => Promise<void>>(async () => {
      throw new Error("native delete failed");
    });
    const qc = buildQc();
    act(() => qc.open());

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    await flush();

    expect(speakerSelection.list().map((o) => o.id)).toContain("myvoice");
    expect(qc.el.querySelector('.yui-spk[data-spk-id="myvoice"]')).not.toBeNull();
    expect(qc.el.querySelector('.yui-spk[data-spk-id="myvoice"]')?.classList).toContain("is-error");
    expect(qc.el.querySelector(".yui-spk__error")).not.toBeNull();
  });

  it("shows deletion as busy and ignores repeated commits while it is in flight", async () => {
    withUserVoice();
    let resolveRemove: () => void = () => {};
    removeVoice = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRemove = resolve;
        }),
    );
    const qc = buildQc();
    act(() => qc.open());

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    const removingRow = userSpkRow(qc);
    expect(removingRow.getAttribute("aria-busy")).toBe("true");
    expect(removingRow.querySelector<HTMLButtonElement>(".yui-spk__remove")!.disabled).toBe(true);

    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    expect(removeVoice).toHaveBeenCalledOnce();

    resolveRemove();
    await flush();
  });

  it("does NOT fall back / swap the speaker when deleting the active voice file fails", async () => {
    withUserVoice();
    act(() => speakerSelection.select("myvoice"));
    removeVoice = vi.fn<(id: string) => Promise<void>>(async () => {
      throw new Error("native delete failed");
    });
    const qc = buildQc();
    act(() => qc.open());
    swapSpeaker.mockClear();

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    await flush();

    expect(speakerSelection.getActiveId()).toBe("myvoice");
    expect(swapSpeaker).not.toHaveBeenCalled();
  });

  it("removing the active user voice falls back to default and swaps the speaker", async () => {
    withUserVoice();
    act(() => speakerSelection.select("myvoice"));
    const qc = buildQc();
    act(() => qc.open());

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    await flush();

    // store fell back to the bundled default
    expect(speakerSelection.getActiveId()).toBe("natsume");
    // speaker reloaded onto the fallback
    expect(swapSpeaker).toHaveBeenCalled();
    expect(swapSpeaker.mock.calls.at(-1)![0]).toMatchObject({ id: "natsume" });
  });

  // ── Speaker: naming row (pick → name → copy+register) ────────────────────────

  function spkNamingInput(qc: { el: HTMLElement }): HTMLInputElement | null {
    return qc.el.querySelector<HTMLInputElement>(".yui-spk--renaming .yui-ep-input");
  }

  it("clicking add invokes pickVoiceImport, and a picked file shows a naming row seeded with the file stem", async () => {
    pickVoiceImport = vi.fn(async () => stagedPick("import-natsume", "Natsume"));
    const qc = buildQc({ pickVoiceImport });
    act(() => qc.open());

    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await flush();

    expect(pickVoiceImport).toHaveBeenCalledOnce();
    expect(commitVoiceImport).not.toHaveBeenCalled();
    const input = spkNamingInput(qc)!;
    expect(input).not.toBeNull();
    expect(input.value).toBe("Natsume");
    expect(qc.el.querySelector(".yui-spk__rename-hint")).not.toBeNull();
  });

  // A duplicate name replaces that voice's clip outright. The naming row is seeded from the picked
  // file's stem, so a user can land on an existing name without ever meaning to — say so before Enter.
  function spkOverwriteWarn(qc: { el: HTMLElement }): HTMLElement | null {
    return qc.el.querySelector<HTMLElement>(".yui-spk__overwrite-warn");
  }

  it("warns on the naming row when the seeded name already names an existing voice", async () => {
    pickVoiceImport = vi.fn(async () => stagedPick("import-natsume", "natsume"));
    const qc = buildQc({ pickVoiceImport });
    act(() => qc.open());

    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await flush();

    expect(spkNamingInput(qc)!.value).toBe("natsume");
    expect(spkOverwriteWarn(qc)).not.toBeNull();
  });

  it("warns for a lossy name whose derived voice id collides, though the raw strings differ", async () => {
    // The native id of a lossy name is hash-derived ("エイメス" → "voice-b5a1f4"), so this
    // collision is only visible through voiceIdFromName — a raw-name or sanitizeStem
    // prediction would stay silent while Enter overwrites the existing voice.
    speakerSelection.addUserOption({
      id: "voice-b5a1f4",
      label: "エイメス",
      ref_url: "asset://localhost/app-data/references/voice-b5a1f4/clip.mp3",
      source: "user",
    });
    pickVoiceImport = vi.fn(async () => stagedPick("import-aimesu", "エイメス"));
    const qc = buildQc({ pickVoiceImport });
    act(() => qc.open());

    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await flush();

    expect(spkNamingInput(qc)!.value).toBe("エイメス");
    expect(spkOverwriteWarn(qc)).not.toBeNull();
  });

  it("shows no warning for a name that does not collide", async () => {
    pickVoiceImport = vi.fn(async () => stagedPick("import-brand-new", "Brand New"));
    const qc = buildQc({ pickVoiceImport });
    act(() => qc.open());

    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await flush();

    expect(spkOverwriteWarn(qc)).toBeNull();
  });

  it("the warning tracks what is typed — appears and clears without re-rendering the row", async () => {
    pickVoiceImport = vi.fn(async () => stagedPick("import-brand-new", "Brand New"));
    const qc = buildQc({ pickVoiceImport });
    act(() => qc.open());

    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await flush();
    const input = spkNamingInput(qc)!;
    expect(spkOverwriteWarn(qc)).toBeNull();

    input.value = "ayase";
    act(() => {
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(spkOverwriteWarn(qc)).not.toBeNull();

    input.value = "ayase 2";
    act(() => {
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(spkOverwriteWarn(qc)).toBeNull();
  });

  it("cancelling the OS picker (null) shows no naming row and never calls commitVoiceImport", async () => {
    pickVoiceImport = vi.fn(async () => null);
    const qc = buildQc({ pickVoiceImport });
    act(() => qc.open());

    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await flush();

    expect(spkNamingInput(qc)).toBeNull();
    expect(commitVoiceImport).not.toHaveBeenCalled();
  });

  it("Esc on the naming row cancels the whole import — commitVoiceImport is never called", async () => {
    const pending = stagedPick("import-natsume", "Natsume");
    pickVoiceImport = vi.fn(async () => pending);
    const onCloseWindow = vi.fn();
    const qc = buildQc({ pickVoiceImport, commitVoiceImport, onCloseWindow });
    act(() => qc.open());
    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await flush();

    const input = spkNamingInput(qc)!;
    input.value = "discarded";
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

    expect(commitVoiceImport).not.toHaveBeenCalled();
    expect(pending.discard).toHaveBeenCalledTimes(1);
    expect(spkNamingInput(qc)).toBeNull();
    expect(onCloseWindow).not.toHaveBeenCalled(); // Escape must not leak to the window's close
  });

  it("Enter on the naming row commits with the staged id and the typed name", async () => {
    pickVoiceImport = vi.fn(async () => stagedPick("import-natsume", "Natsume"));
    commitVoiceImport = vi.fn(async () => {
      speakerSelection.addUserOption(USER_VOICE);
    });
    const qc = buildQc({ pickVoiceImport, commitVoiceImport });
    act(() => qc.open());
    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await flush();

    const input = spkNamingInput(qc)!;
    input.value = "My Voice";
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await flush();

    expect(commitVoiceImport).toHaveBeenCalledOnce();
    expect(commitVoiceImport).toHaveBeenCalledWith("import-natsume", "My Voice", undefined);
    expect(spkNamingInput(qc)).toBeNull();
    expect(qc.el.querySelector('.yui-spk[data-spk-id="myvoice"]')).not.toBeNull();
  });

  // Real browsers fire `blur` SYNCHRONOUSLY when a focused element is removed from the document —
  // jsdom does not, so this test dispatches it manually to reproduce what a real engine would do.
  // commitPendingImport's own cfg.render() (called before the commitImport await settles) replaces
  // the naming row's innerHTML, detaching the still-focused input. If the pending state isn't
  // cleared until AFTER that render, the blur listener's guard reads stale state and re-enters
  // commitPendingImport, double-committing the same import.
  it("a synchronous blur fired by render() removing the input does not double-commit", async () => {
    pickVoiceImport = vi.fn(async () => stagedPick("import-natsume", "Natsume"));
    let resolveCommit: () => void = () => {};
    commitVoiceImport = vi.fn(
      () =>
        new Promise<void>((res) => {
          resolveCommit = res;
        }),
    );
    const qc = buildQc({ pickVoiceImport, commitVoiceImport });
    act(() => qc.open());
    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await flush();

    const input = spkNamingInput(qc)!;
    input.value = "My Voice";
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    // At this point commitPendingImport has run synchronously up to its first render — the input
    // is detached from the document (innerHTML replaced), but the reference and its listeners are
    // still live. Simulate the real-engine synchronous blur that detachment triggers.
    act(() => {
      fireEvent.blur(input);
    });

    expect(commitVoiceImport).toHaveBeenCalledOnce();

    resolveCommit();
    await flush();
  });

  it("shows the loading row during commit, not during the pick step", async () => {
    let resolvePick: (v: PickedVoiceImport | null) => void = () => {};
    pickVoiceImport = vi.fn(
      () =>
        new Promise<PickedVoiceImport | null>((res) => {
          resolvePick = res;
        }),
    );
    let resolveCommit: () => void = () => {};
    commitVoiceImport = vi.fn(
      () =>
        new Promise<void>((res) => {
          resolveCommit = res;
        }),
    );
    const qc = buildQc({ pickVoiceImport, commitVoiceImport });
    act(() => qc.open());

    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    // Pick is still in flight (mirrors a blocking native OS dialog) — no loading spinner yet.
    expect(qc.el.querySelector(".yui-spk__loading")).toBeNull();

    resolvePick(stagedPick("import-x", "x"));
    await flush();
    const input = spkNamingInput(qc)!;
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await flush();

    const loading = qc.el.querySelector<HTMLElement>(".yui-spk__loading")!;
    expect(loading).not.toBeNull();
    expect(loading.querySelector(".yui-spk__spin")).not.toBeNull();
    expect(loading.querySelector(".yui-spk__loading-name")!.textContent).toContain("불러오는 중");
    expect(spkNamingInput(qc)).toBeNull(); // naming row replaced by the spinner during commit

    resolveCommit();
    await flush();
  });

  it("a failed commit shows the inline error and clears the naming row", async () => {
    pickVoiceImport = vi.fn(async () => stagedPick("import-x", "x"));
    commitVoiceImport = vi.fn(async () => {
      throw new Error("bad voice");
    });
    const qc = buildQc({ pickVoiceImport, commitVoiceImport });
    act(() => qc.open());
    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await flush();

    const input = spkNamingInput(qc)!;
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await flush();

    const err = qc.el.querySelector<HTMLElement>(".yui-spk__import-error")!;
    expect(err).not.toBeNull();
    expect(err.hidden).toBe(false);
    expect(qc.el.querySelector(".yui-spk__loading")).toBeNull();
    expect(spkNamingInput(qc)).toBeNull();
  });

  it("a successful commit clears the loading row and error notice", async () => {
    pickVoiceImport = vi.fn(async () => stagedPick("import-x", "myvoice"));
    commitVoiceImport = vi.fn(async () => {
      speakerSelection.addUserOption(USER_VOICE);
    });
    const qc = buildQc({ pickVoiceImport, commitVoiceImport });
    act(() => qc.open());
    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await flush();

    const input = spkNamingInput(qc)!;
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await flush();

    expect(qc.el.querySelector(".yui-spk__loading")).toBeNull();
    expect(qc.el.querySelector<HTMLElement>(".yui-spk__import-error")!.hidden).toBe(true);
    expect(qc.el.querySelector('.yui-spk[data-spk-id="myvoice"]')).not.toBeNull();
  });

  it("caps the speaker list in a scroll container; the add-row footer lives OUTSIDE it", () => {
    const qc = buildQc();
    act(() => qc.open());

    const scroll = qc.el.querySelector<HTMLElement>(".yui-spk-scroll")!;
    const group = qc.el.querySelector<HTMLElement>(".yui-spks")!;
    const foot = qc.el.querySelector<HTMLElement>(".yui-spk-foot")!;
    expect(scroll.contains(group)).toBe(true);
    expect(scroll.contains(foot)).toBe(false);
    expect(foot.querySelector(".yui-spk--add")).not.toBeNull();
  });

  it("leaves clip-backed speaker option buttons enabled (not disabled)", () => {
    const qc = buildQc();
    act(() => qc.open());

    // default speakers all carry a ref_url (clip) → option buttons are enabled.
    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    for (const r of rows) {
      expect(r.querySelector<HTMLButtonElement>(".yui-spk__refresh")!.disabled).toBe(false);
      expect(r.querySelector<HTMLButtonElement>(".yui-spk__preview")!.disabled).toBe(false);
    }
  });

  it("a row click swaps and the roved row is tabbable (tabIndex 0)", () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    // Active (default selected) row has roving tabindex 0.
    const active = rows.find((r) => r.getAttribute("aria-checked") === "true")!;
    expect(active.tabIndex).toBe(0);

    // Click inactive row → swap.
    act(() => rows[1].dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(swapSpeaker).toHaveBeenCalledOnce();
    expect(swapSpeaker.mock.calls[0][0]).toMatchObject({ id: "ayase" });
  });

  it("Enter on a focused non-active speaker row selects it (swaps)", () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    act(() => rows[1].dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));

    expect(swapSpeaker).toHaveBeenCalledOnce();
    expect(swapSpeaker.mock.calls[0][0]).toMatchObject({ id: "ayase" });
  });

  it("Space on a focused non-active speaker row selects it (swaps)", () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    act(() => rows[2].dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true })));

    expect(swapSpeaker).toHaveBeenCalledOnce();
    expect(swapSpeaker.mock.calls[0][0]).toMatchObject({ id: "rena" });
  });

  it("ArrowDown moves roving focus to the next speaker row WITHOUT swapping", () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    rows[0].focus();
    act(() =>
      rows[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
    );

    // roving focus moved; selection unchanged until Enter/Space
    expect(document.activeElement).toBe(rows[1]);
    expect(rows[1].tabIndex).toBe(0);
    expect(rows[0].tabIndex).toBe(-1);
    // manual activation: roving moves focus only — selection (aria-checked) must not follow
    expect(rows[1].getAttribute("aria-checked")).toBe("false");
    expect(rows[0].getAttribute("aria-checked")).toBe("true");
    expect(swapSpeaker).not.toHaveBeenCalled();
    expect(speakerSelection.getActiveId()).toBe("natsume");
  });

  it("ArrowUp wraps roving focus from the first to the last speaker row", () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    rows[0].focus();
    act(() =>
      rows[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })),
    );

    expect(document.activeElement).toBe(rows[2]);
  });

  it("keeps the roving speaker tabindex on the last-roved row across a re-render", async () => {
    // A rejected commit on a different row re-renders (finally → renderSpeakers) while the
    // active id stays put — the seam that proves roving-tabindex survives a real re-render.
    swapSpeaker = vi.fn(async () => {
      throw new Error("swap failed");
    });
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    rows[0].focus();
    // rove down to Ayase (unchecked) without committing → spkRovedId = ayase
    act(() =>
      rows[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
    );
    expect(rows[1].tabIndex).toBe(0);

    // commit Rena (a DIFFERENT row than the roved Ayase); its swap REJECTS, so active stays
    // natsume but finally still re-renders. A wrong rovedId re-point on commit would move
    // the tab stop to Rena — this asserts it stays on the roved Ayase.
    act(() => rows[2].dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await flush();

    const after = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    expect(speakerSelection.getActiveId()).toBe("natsume"); // rejected swap left active untouched
    // roving tabindex must remain on Ayase — not snap to the checked Natsume, nor to Rena
    expect(after[1].tabIndex).toBe(0);
    expect(after[0].tabIndex).toBe(-1);
    expect(after[2].tabIndex).toBe(-1);
  });

  it("clicking the ▶ preview button does NOT trigger row selection", () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const preview = rows[1].querySelector<HTMLButtonElement>(".yui-spk__preview")!;
    expect(preview).not.toBeNull();
    act(() => preview.click());

    // the preview audition must not select/swap the row
    expect(swapSpeaker).not.toHaveBeenCalled();
  });

  it("resolves the default audition URL against the document location", async () => {
    const seen: string[] = [];
    class FakeAudio {
      constructor(src: string) {
        seen.push(src);
      }
      addEventListener() {}
      play() {
        return Promise.resolve();
      }
      pause() {}
    }
    const OrigAudio = globalThis.Audio;
    (globalThis as { Audio: unknown }).Audio = FakeAudio as unknown;
    try {
      const qc = buildQc();
      act(() => qc.open());

      const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
      act(() => rows[1].querySelector<HTMLButtonElement>(".yui-spk__preview")!.click());
      await flush();

      expect(seen).toEqual([new URL("/references/ayase.wav", globalThis.location.href).href]);
    } finally {
      (globalThis as { Audio: unknown }).Audio = OrigAudio;
    }
  });

  it("keeps audition state on the visible preview button after disarming delete", async () => {
    withUserVoice();
    let plays = 0;
    let pauses = 0;
    class FakeAudio {
      addEventListener() {}
      play() {
        plays += 1;
        return Promise.resolve();
      }
      pause() {
        pauses += 1;
      }
    }
    const OrigAudio = globalThis.Audio;
    (globalThis as { Audio: unknown }).Audio = FakeAudio as unknown;
    try {
      const qc = buildQc();
      act(() => qc.open());
      act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());

      act(() =>
        qc.el
          .querySelector<HTMLElement>('.yui-spk[data-spk-id="ayase"]')!
          .querySelector<HTMLButtonElement>(".yui-spk__preview")!
          .click(),
      );
      await flush();

      const visiblePreview = qc.el
        .querySelector<HTMLElement>('.yui-spk[data-spk-id="ayase"]')!
        .querySelector<HTMLButtonElement>(".yui-spk__preview")!;
      expect(visiblePreview.classList).toContain("is-playing");
      act(() => visiblePreview.click());
      await flush();
      expect(plays).toBe(1);
      expect(pauses).toBe(1);
    } finally {
      (globalThis as { Audio: unknown }).Audio = OrigAudio;
    }
  });

  describe("the audition stops", () => {
    let pauses = 0;
    class FakeAudio {
      addEventListener() {}
      play() {
        return Promise.resolve();
      }
      pause() {
        pauses += 1;
      }
    }
    const OrigAudio = globalThis.Audio;
    beforeEach(() => {
      pauses = 0;
      (globalThis as { Audio: unknown }).Audio = FakeAudio as unknown;
    });
    afterEach(() => {
      (globalThis as { Audio: unknown }).Audio = OrigAudio;
    });

    async function playing(id: string, extra?: Parameters<typeof buildQc>[0]) {
      const qc = buildQc(extra);
      act(() => qc.open());
      const row = () => qc.el.querySelector<HTMLElement>(`.yui-spk[data-spk-id="${id}"]`)!;
      act(() => row().querySelector<HTMLButtonElement>(".yui-spk__preview")!.click());
      await flush();
      expect(row().querySelector(".yui-spk__preview")!.classList).toContain("is-playing");
      return qc;
    }

    it.each([
      [
        "a swap starts",
        async () => {
          swapSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(
            () => new Promise<void>(() => {}),
          );
          const qc = await playing("ayase");
          act(() => qc.el.querySelector<HTMLElement>('.yui-spk[data-spk-id="rena"]')!.click());
        },
      ],
      [
        "the playing row is removed",
        async () => {
          withUserVoice();
          const qc = await playing("myvoice");
          act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
          act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
          await flush();
        },
      ],
      [
        "the window closes",
        async () => {
          await playing("ayase", { onCloseWindow: vi.fn() });
          act(() => {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          });
        },
      ],
    ])("when %s", async (_name, act_) => {
      await act_();

      expect(pauses).toBe(1);
    });
  });

  it("disables the ▶ preview button when a speaker has an empty ref_url", () => {
    speakerSelection = createSpeakerSelection({
      available: [
        { id: "natsume", label: "Natsume", ref_url: "/references/natsume.wav" },
        { id: "noclip", label: "Noclip", ref_url: "" },
      ],
      defaultValue: "natsume",
    });
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const withClip = rows[0].querySelector<HTMLButtonElement>(".yui-spk__preview")!;
    const noClip = rows[1].querySelector<HTMLButtonElement>(".yui-spk__preview")!;
    expect(withClip.disabled).toBe(false);
    expect(noClip.disabled).toBe(true);
  });

  it("reflects an external speakerSelection change (cross-window) while open", () => {
    const qc = buildQc();
    act(() => qc.open());

    act(() => speakerSelection.select("rena"));

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const active = rows.find((r) => r.getAttribute("aria-checked") === "true")!;
    expect(active.querySelector(".yui-spk__name")!.textContent).toBe("Rena");
  });

  it("renders a speaker label with HTML metacharacters as literal text (no innerHTML injection)", () => {
    const evil = "a<img src=x onerror=alert(1)>b";
    speakerSelection = createSpeakerSelection({
      available: [{ id: "natsume", label: evil, ref_url: "/references/natsume.wav" }],
      defaultValue: "natsume",
    });
    const qc = buildQc();
    act(() => qc.open());

    const name = qc.el.querySelector<HTMLElement>(".yui-spk[role=radio] .yui-spk__name")!;
    expect(name.textContent).toBe(evil);
    expect(name.querySelector("img")).toBeNull();
    expect(qc.el.querySelector(".yui-spks img")).toBeNull();
  });

  it("activates a speaker whose id contains a double-quote without throwing", async () => {
    const evilId = 'ナ"ツメ';
    speakerSelection = createSpeakerSelection({
      available: [
        { id: "natsume", label: "Natsume", ref_url: "/references/natsume.wav" },
        { id: evilId, label: "Quoted", ref_url: "/references/quoted.wav" },
      ],
      defaultValue: "natsume",
    });
    swapSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(async (option) => {
      act(() => speakerSelection.select(option.id));
    });
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const quoted = rows.find((r) => r.dataset.spkId === evilId)!;
    expect(quoted.dataset.spkId).toBe(evilId);

    expect(() => act(() => quoted.click())).not.toThrow();
    await flush();

    const after = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const active = after.find((r) => r.getAttribute("aria-checked") === "true")!;
    expect(active.dataset.spkId).toBe(evilId);
    expect(speakerSelection.getActiveId()).toBe(evilId);
  });

  // ── Speaker row reference-voice refresh button ──────────────────────────────

  it("renders a .yui-spk__refresh button per speaker row, before the ▶ preview", () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      const refresh = r.querySelector<HTMLButtonElement>(".yui-spk__refresh");
      const preview = r.querySelector<HTMLButtonElement>(".yui-spk__preview");
      expect(refresh).not.toBeNull();
      expect(preview).not.toBeNull();
      // refresh sits BEFORE preview in source/visual order
      expect(refresh!.compareDocumentPosition(preview!) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
  });

  it("disables the refresh button when a speaker has an empty ref_url", () => {
    speakerSelection = createSpeakerSelection({
      available: [
        { id: "natsume", label: "Natsume", ref_url: "/references/natsume.wav" },
        { id: "noclip", label: "Noclip", ref_url: "" },
      ],
      defaultValue: "natsume",
    });
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const withClip = rows[0].querySelector<HTMLButtonElement>(".yui-spk__refresh")!;
    const noClip = rows[1].querySelector<HTMLButtonElement>(".yui-spk__refresh")!;
    expect(withClip.disabled).toBe(false);
    expect(noClip.disabled).toBe(true);
  });

  it("clicking the refresh button calls refreshSpeaker and does NOT change the active selection", async () => {
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const ayase = rows[1]; // non-active
    const refresh = ayase.querySelector<HTMLButtonElement>(".yui-spk__refresh")!;
    act(() => refresh.click());

    expect(refreshSpeaker).toHaveBeenCalledOnce();
    expect(refreshSpeaker.mock.calls[0][0]).toMatchObject({
      id: "ayase",
      ref_url: "/references/ayase.wav",
    });
    // refresh must not select/swap the row (stopPropagation) — active stays natsume
    expect(swapSpeaker).not.toHaveBeenCalled();
    expect(speakerSelection.getActiveId()).toBe("natsume");

    await flush();
    expect(speakerSelection.getActiveId()).toBe("natsume");
  });

  it("on a rejected refreshSpeaker the row gets the error state", async () => {
    refreshSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(async () => {
      throw new Error("update failed");
    });
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    act(() => rows[2].querySelector<HTMLButtonElement>(".yui-spk__refresh")!.click()); // Rena
    await flush();

    const errorRow = qc.el.querySelector<HTMLElement>(".yui-spk.is-error")!;
    expect(errorRow).not.toBeNull();
    expect(errorRow.querySelector(".yui-spk__name")!.textContent).toBe("Rena");
    expect(errorRow.getAttribute("aria-invalid")).toBe("true");
    const errMsg = qc.el.querySelector(".yui-spk__error")!;
    expect(errMsg.textContent).toContain("갱신하지 못했어요");
    // refresh leaves the active selection untouched
    expect(speakerSelection.getActiveId()).toBe("natsume");
  });

  it("shows the success note after a resolved refresh, then auto-reverts to idle", async () => {
    vi.useFakeTimers();
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    act(() => rows[1].querySelector<HTMLButtonElement>(".yui-spk__refresh")!.click()); // Ayase
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    }); // let the refreshSpeaker promise settle

    expect(qc.el.querySelector(".yui-spk__note")).not.toBeNull();
    expect(qc.el.querySelector(".yui-spk__note")!.textContent).toContain("갱신했어요");

    // auto-revert clears the note after the dwell
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2400);
    });
    expect(qc.el.querySelector(".yui-spk__note")).toBeNull();

    vi.useRealTimers();
  });

  it("returns focus to the refresh button once a keyboard-started refresh settles", async () => {
    let resolveRefresh: () => void = () => {};
    refreshSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(
      () =>
        new Promise<void>((res) => {
          resolveRefresh = res;
        }),
    );
    const qc = buildQc();
    act(() => qc.open());
    const refresh = () =>
      qc.el.querySelector<HTMLElement>('.yui-spk[data-spk-id="ayase"] .yui-spk__refresh')!;

    refresh().focus();
    act(() => refresh().click());
    // A real engine drops focus from a control that turns disabled; jsdom keeps it, so the test drops it.
    expect(refresh().hasAttribute("disabled")).toBe(true);
    document.body.tabIndex = -1;
    document.body.focus();
    expect(document.activeElement).toBe(document.body);

    resolveRefresh();
    await flush();

    expect(document.activeElement).toBe(refresh());
  });

  it("ignores a re-entrant refresh while the same row is already refreshing", async () => {
    let resolveRefresh: () => void = () => {};
    refreshSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(
      () =>
        new Promise<void>((res) => {
          resolveRefresh = res;
        }),
    );
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const refresh = rows[1].querySelector<HTMLButtonElement>(".yui-spk__refresh")!;
    act(() => refresh.click());
    // a second click while in-flight must be ignored (button is also disabled, but guard defends)
    const stillRefresh = qc.el
      .querySelectorAll<HTMLElement>(".yui-spk[role=radio]")[1]
      .querySelector<HTMLButtonElement>(".yui-spk__refresh")!;
    act(() => stillRefresh.click());

    expect(refreshSpeaker).toHaveBeenCalledOnce();

    resolveRefresh?.();
    await flush();
  });

  it("does not render the success note or schedule a dwell timer when disposed mid-refresh", async () => {
    vi.useFakeTimers();
    let resolveRefresh: () => void = () => {};
    refreshSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(
      () =>
        new Promise<void>((res) => {
          resolveRefresh = res;
        }),
    );
    const qc = buildQc();
    act(() => qc.open());

    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    act(() => rows[1].querySelector<HTMLButtonElement>(".yui-spk__refresh")!.click()); // Ayase

    // dispose while the refresh promise is still pending
    act(() => qc.dispose());

    // the now-resolving refresh must not write to the torn-down DOM
    resolveRefresh?.();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(qc.el.querySelector(".yui-spk__note")).toBeNull();

    // and no leaked dwell timer fires the note later
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2400);
    });
    expect(qc.el.querySelector(".yui-spk__note")).toBeNull();

    vi.useRealTimers();
  });

  // ── Kept list rules: the import lifecycle, rename blur, the fallback swap, the busy row ─────────

  const clickAdd = (qc: { el: HTMLElement }) =>
    act(() => qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());

  it("one picker at a time: a second add click while the pick is open does not pick again", async () => {
    pickVoiceImport = vi.fn(() => new Promise<PickedVoiceImport | null>(() => {}));
    const qc = buildQc({ pickVoiceImport });
    act(() => qc.open());

    clickAdd(qc);
    clickAdd(qc);
    await flush();

    expect(pickVoiceImport).toHaveBeenCalledTimes(1);
  });

  it("a rejected pick shows the inline error and logs voice_import_failed", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    pickVoiceImport = vi.fn(async () => {
      throw new Error("unsupported audio type");
    });
    const qc = buildQc({ pickVoiceImport });
    act(() => qc.open());

    clickAdd(qc);
    await flush();

    expect(qc.el.querySelector<HTMLElement>(".yui-spk__import-error")!.hidden).toBe(false);
    expect(error).toHaveBeenCalledWith("[YUI][quick-controls] voice_import_failed", {
      error: "Error: unsupported audio type",
    });
    expect(spkNamingInput(qc)).toBeNull();
  });

  it("a pick after a rejected one hides the stale error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    pickVoiceImport = vi.fn<() => Promise<PickedVoiceImport | null>>(async () => null);
    pickVoiceImport.mockRejectedValueOnce(new Error("unsupported audio type"));
    const qc = buildQc({ pickVoiceImport });
    act(() => qc.open());
    clickAdd(qc);
    await flush();
    expect(qc.el.querySelector<HTMLElement>(".yui-spk__import-error")!.hidden).toBe(false);

    clickAdd(qc);
    await flush();

    expect(qc.el.querySelector<HTMLElement>(".yui-spk__import-error")!.hidden).toBe(true);
  });

  it("disposing the panel discards the staged copy of an open naming row", async () => {
    const pending = stagedPick("import-natsume", "Natsume");
    pickVoiceImport = vi.fn(async () => pending);
    const qc = buildQc({ pickVoiceImport });
    act(() => qc.open());
    clickAdd(qc);
    await flush();
    expect(spkNamingInput(qc)).not.toBeNull();

    act(() => qc.dispose());

    expect(pending.discard).toHaveBeenCalledTimes(1);
  });

  it("a pick that resolves after the panel is disposed is discarded", async () => {
    const pending = stagedPick("import-natsume", "Natsume");
    let resolvePick: (v: PickedVoiceImport | null) => void = () => {};
    pickVoiceImport = vi.fn(
      () =>
        new Promise<PickedVoiceImport | null>((res) => {
          resolvePick = res;
        }),
    );
    const qc = buildQc({ pickVoiceImport });
    act(() => qc.open());
    clickAdd(qc);
    await flush();

    act(() => qc.dispose());
    resolvePick(pending);
    await flush();

    expect(pending.discard).toHaveBeenCalledTimes(1);
    expect(spkNamingInput(qc)).toBeNull();
  });

  it("a blur on the rename field commits the typed name", () => {
    withUserVoice();
    const qc = buildQc();
    act(() => qc.open());

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__rename")!.click());
    const input = userSpkRow(qc).querySelector<HTMLInputElement>(".yui-ep-input")!;
    input.value = "블러 이름";
    act(() => {
      fireEvent.blur(input);
    });

    expect(speakerSelection.list().find((o) => o.id === "myvoice")!.label).toBe("블러 이름");
    expect(userSpkRow(qc).querySelector(".yui-ep-input")).toBeNull();
  });

  it("keys typed in the rename field do not move the row focus", () => {
    withUserVoice();
    const qc = buildQc();
    act(() => qc.open());

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__rename")!.click());
    const input = userSpkRow(qc).querySelector<HTMLInputElement>(".yui-ep-input")!;
    act(() =>
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
    );

    expect(document.activeElement).toBe(input);
    expect(swapSpeaker).not.toHaveBeenCalled();
  });

  it("a failed fallback swap after removing the active voice logs and leaves the fallback listed", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    withUserVoice();
    speakerSelection.select("myvoice");
    swapSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(async () => {
      throw new Error("swap failed");
    });
    const qc = buildQc();
    act(() => qc.open());

    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    act(() => userSpkRow(qc).querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    await flush();

    expect(error).toHaveBeenCalledWith("[YUI][quick-controls] voice_fallback_swap_failed", {
      error: "Error: swap failed",
    });
    expect(qc.el.querySelector('.yui-spk[data-spk-id="myvoice"]')).toBeNull();
    expect(
      qc.el.querySelector('.yui-spk[data-spk-id="natsume"]')!.getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("a row being swapped to drops its preview button while the others keep theirs", () => {
    swapSpeaker = vi.fn<(option: SpeakerOption) => Promise<void>>(
      () => new Promise<void>(() => {}),
    );
    const qc = buildQc();
    act(() => qc.open());
    const rows = Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));

    act(() => rows[1].click());

    expect(rows[1].querySelector(".yui-spk__preview")).toBeNull();
    expect(rows[2].querySelector(".yui-spk__preview")).not.toBeNull();
  });
});
