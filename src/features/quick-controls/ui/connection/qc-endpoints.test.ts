// @vitest-environment jsdom
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { AvatarOption } from "../../../../config/validators/avatar/types";
import type { createVrmSelection } from "../../../../io/assets/vrm-selection";
import type {
  createSpeakerSelection,
  SpeakerOption,
} from "../../../../io/voice/voices/speaker-selection";
import type { PickedVoiceImport } from "../../../../io/voice/voices/voice-import-flow";
import { createLipsyncSettings } from "../../../../settings/avatar/lipsync-settings";
import { createAgentSettings } from "../../../../settings/backend/agent-settings";
import {
  createChatKeySettings,
  createSttKeySettings,
  createTtsKeySettings,
} from "../../../../settings/backend/api-key-settings";
import { createEndpointsSettings } from "../../../../settings/backend/endpoints-settings";
import { createSttServerSettings } from "../../../../settings/backend/stt-server-settings";
import { createProactiveSettings } from "../../../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../../../settings/cues/schedule-settings";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import {
  defaultQcArgs,
  inMemoryAgentStorage,
  inMemoryApiKeyStorage,
  makeSpeakerSelection,
  makeVrmSelection,
  optionNames,
  pickOption,
} from "../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("createQuickControls — endpoints + API keys", () => {
  let mount: HTMLElement;
  let onGainPreview: Mock<(mouthOpen: number) => void>;
  let onGainPreviewEnd: Mock<() => void>;
  let lipsync: ReturnType<typeof createLipsyncSettings>;
  let agentSettings: ReturnType<typeof createAgentSettings>;
  let endpointsSettings: ReturnType<typeof createEndpointsSettings>;
  let sttServerSettings: ReturnType<typeof createSttServerSettings>;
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
    sttServerSettings = createSttServerSettings();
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
      sttServerSettings,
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

  // ── Endpoint section ─────────────────────────────────────────────────────

  it("renders the per-service sections on their pages (chat on Connection, STT on Listening, TTS on Voice), each with a yui-select", () => {
    const qc = buildQc();
    qc.open();

    const sections = ["connection", "voice"].flatMap((tab) =>
      Array.from(qc.el.querySelectorAll<HTMLElement>(`#yui-panel-${tab} .yui-svc`)),
    );
    expect(sections.map((s) => s.dataset.svc)).toEqual(["chat", "tts", "stt"]);
    // each leads with a type dropdown.
    for (const s of sections) {
      expect(s.querySelector(".yui-select")).not.toBeNull();
    }
    // Chat (chat_api) and TTS (tts_provider) lead with live dropdowns; STT is inert (--single).
    const single = sections.map((s) =>
      s.querySelector(".yui-select")!.classList.contains("yui-select--single"),
    );
    expect(single).toEqual([false, false, true]);

    // each section carries its own URL field(s) inside it.
    const fieldIn = (svc: string, key: string): boolean =>
      !!qc.el.querySelector(`.yui-svc[data-svc="${svc}"] .yui-input-row[data-ep-field="${key}"]`);
    expect(fieldIn("chat", "chat_base_url")).toBe(true);
    expect(fieldIn("chat", "chat_model")).toBe(true);
    expect(fieldIn("stt", "stt_base_url")).toBe(true);
    expect(fieldIn("tts", "tts_base_url")).toBe(true);
    expect(fieldIn("tts", "tts_model")).toBe(true);

    act(() => qc.dispose());
  });

  it("populates endpoint placeholders from getEndpointDefaults()", () => {
    const defaults = {
      chat_base_url: "http://localhost:8643/v1",
      tts_base_url: "http://localhost:8092",
      chat_model: "natsume",
    };
    const qc = buildQc({
      getEndpointDefaults: () => defaults as never,
      getSttServerDefaults: () => ({
        stt_base_url: "http://localhost:5517/v1",
        stt_model: "",
        stt_language: "",
      }),
    });

    const ph = (key: string): string =>
      qc.el.querySelector<HTMLInputElement>(`.yui-input-row[data-ep-field="${key}"] .yui-ep-input`)!
        .placeholder;
    expect(ph("chat_base_url")).toBe("http://localhost:8643/v1");
    expect(ph("stt_base_url")).toBe("http://localhost:5517/v1");
    expect(ph("chat_model")).toBe("natsume");

    act(() => qc.dispose());
  });

  it("toggles inline invalid state on a url field via isValidEndpointUrl (empty = no error)", () => {
    const qc = buildQc();
    qc.open();

    const input = qc.el.querySelector<HTMLInputElement>(
      '.yui-input-row[data-ep-field="stt_base_url"] .yui-ep-input',
    )!;
    const row = input.closest<HTMLDivElement>(".yui-input-row")!;

    fireEvent.input(input, { target: { value: "localhost:5517" } });
    expect(row.classList.contains("is-invalid")).toBe(true);
    expect(input.getAttribute("aria-invalid")).toBe("true");

    fireEvent.input(input, { target: { value: "https://localhost:5517/v1" } });
    expect(row.classList.contains("is-invalid")).toBe(false);

    fireEvent.input(input, { target: { value: "" } });
    expect(row.classList.contains("is-invalid")).toBe(false);

    act(() => qc.dispose());
  });

  it("keeps search's is-match and the URL invalid state apart while the query is set", () => {
    const qc = buildQc();
    qc.open();
    const searchInput = qc.el.querySelector<HTMLInputElement>(".yui-search__input")!;
    const field = qc.el.querySelector<HTMLInputElement>(
      '.yui-input-row[data-ep-field="stt_base_url"] .yui-ep-input',
    )!;
    const row = field.closest<HTMLDivElement>(".yui-input-row")!;
    const rowClasses = row.classList;
    const listWrites = [
      vi.spyOn(DOMTokenList.prototype, "add"),
      vi.spyOn(DOMTokenList.prototype, "remove"),
      vi.spyOn(DOMTokenList.prototype, "toggle"),
    ];
    const search = (q: string) => {
      act(() => {
        fireEvent.change(searchInput, { target: { value: q } });
      });
    };

    search("stt");
    expect(row.classList.contains("is-match")).toBe(true);
    expect(row.classList.contains("is-invalid")).toBe(false);

    fireEvent.input(field, { target: { value: "localhost:5517" } });
    expect(row.classList.contains("is-invalid")).toBe(true);
    expect(row.classList.contains("is-match")).toBe(true);

    fireEvent.input(field, { target: { value: "https://localhost:5517/v1" } });
    expect(row.classList.contains("is-invalid")).toBe(false);
    expect(row.classList.contains("is-match")).toBe(true);

    fireEvent.input(field, { target: { value: "localhost:5517" } });
    expect(row.classList.contains("is-invalid")).toBe(true);
    expect(row.classList.contains("is-match")).toBe(true);

    search("");
    expect(row.classList.contains("is-match")).toBe(false);
    expect(row.classList.contains("is-invalid")).toBe(true);
    expect(
      listWrites.some((spy) => spy.mock.contexts.some((context) => context === rowClasses)),
    ).toBe(false);

    act(() => qc.dispose());
  });

  it("reflects and validates a cross-window endpoint change while the focused document is blurred", () => {
    const qc = buildQc();
    qc.open();

    const input = qc.el.querySelector<HTMLInputElement>(
      '.yui-input-row[data-ep-field="stt_base_url"] .yui-ep-input',
    )!;
    input.focus();
    input.value = "https://local-edit.example/v1";
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    expect(document.activeElement).toBe(input);

    act(() => sttServerSettings.set({ stt_base_url: "localhost:5517" }));

    expect(input.value).toBe("localhost:5517");
    expect(input.getAttribute("aria-invalid")).toBe("true");

    act(() => qc.dispose());
  });

  it("persists an endpoint override into the store and per-section reset clears that section's fields", () => {
    const qc = buildQc();
    qc.open();

    const input = qc.el.querySelector<HTMLInputElement>(
      '.yui-input-row[data-ep-field="chat_base_url"] .yui-ep-input',
    )!;
    fireEvent.input(input, { target: { value: "https://api.example.com/v1" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(endpointsSettings.get().chat_base_url).toBe("https://api.example.com/v1");

    fireEvent.click(
      qc.el.querySelector<HTMLButtonElement>('.yui-svc-reset[data-svc-reset="chat"]')!,
    );
    expect(endpointsSettings.get().chat_base_url).toBe("");
    expect(input.value).toBe("");

    act(() => qc.dispose());
  });

  it("the chat reset clears chat_base_url + chat_model + chat_api + the chat key, leaving other sections intact", () => {
    const chatKeySettings = createChatKeySettings();
    chatKeySettings.setApiKey("sk-chat-1");
    const qc = buildQc({ chatKeySettings });
    qc.open();

    endpointsSettings.set({
      chat_base_url: "https://c/v1",
      chat_model: "m",
      chat_api: "chat_completions",
    });
    sttServerSettings.set({ stt_base_url: "https://s" });

    fireEvent.click(
      qc.el.querySelector<HTMLButtonElement>('.yui-svc-reset[data-svc-reset="chat"]')!,
    );
    expect(endpointsSettings.get().chat_base_url).toBe("");
    expect(endpointsSettings.get().chat_model).toBe("");
    expect(endpointsSettings.get().chat_api).toBe("");
    expect(chatKeySettings.get().apiKey).toBe("");
    // STT field is untouched by the chat reset.
    expect(sttServerSettings.get().stt_base_url).toBe("https://s");

    act(() => qc.dispose());
  });

  it("the tts reset clears tts_base_url + tts_model + tts_provider + the tts key", () => {
    const ttsKeySettings = createTtsKeySettings({ storage: inMemoryApiKeyStorage() });
    ttsKeySettings.setApiKey("sk-tts-1");
    const qc = buildQc({ ttsKeySettings });
    qc.open();

    endpointsSettings.set({ tts_base_url: "http://t", tts_model: "m", tts_provider: "openai" });

    fireEvent.click(
      qc.el.querySelector<HTMLButtonElement>('.yui-svc-reset[data-svc-reset="tts"]')!,
    );
    expect(endpointsSettings.get().tts_base_url).toBe("");
    expect(endpointsSettings.get().tts_model).toBe("");
    expect(endpointsSettings.get().tts_provider).toBe("");
    expect(ttsKeySettings.get().apiKey).toBe("");

    act(() => qc.dispose());
  });

  it("the stt reset clears stt_base_url and leaves the shared stt key", () => {
    const sttKeySettings = createSttKeySettings({ storage: inMemoryApiKeyStorage() });
    sttKeySettings.setApiKey("sk-stt-1");
    const qc = buildQc({ sttKeySettings });
    qc.open();

    sttServerSettings.set({ stt_base_url: "https://stt.example.com/v1" });

    fireEvent.click(
      qc.el.querySelector<HTMLButtonElement>('.yui-svc-reset[data-svc-reset="stt"]')!,
    );
    expect(sttServerSettings.get().stt_base_url).toBe("");
    expect(sttKeySettings.get().apiKey).toBe("sk-stt-1");

    act(() => qc.dispose());
  });

  // ── chat API key field ────────────────────────────────────────────────────

  function chatKeyInput(qc: { el: HTMLElement }): HTMLInputElement {
    return qc.el.querySelector<HTMLInputElement>(
      '.yui-input-row[data-key-prefix="chatkey"] .yui-chatkey__input',
    )!;
  }

  it("renders a masked chat API-key field in the connection panel with no autofill leakage", () => {
    const qc = buildQc();
    qc.open();

    const input = chatKeyInput(qc);
    expect(input).not.toBeNull();
    // Masked by default + no browser autofill of a secret.
    expect(input.type).toBe("password");
    expect(input.getAttribute("autocomplete")).toBe("off");
    expect(input.getAttribute("spellcheck")).toBe("false");
    expect(input.hasAttribute("name")).toBe(false);
    // Lives in the connection tab, near the endpoint rows (chat credential).
    const connPanel = qc.el.querySelector<HTMLElement>("#yui-panel-connection")!;
    expect(connPanel.contains(input)).toBe(true);

    act(() => qc.dispose());
  });

  it("prefills from the store and says no key is saved without revealing any value", () => {
    const chatKeySettings = createChatKeySettings();
    const qc = buildQc({ chatKeySettings });
    qc.open();

    const input = chatKeyInput(qc);
    // No override → empty field, never a placeholder/sublabel that leaks a value.
    expect(input.value).toBe("");
    const row = input.closest<HTMLDivElement>(".yui-input-row")!;
    const sub = row.querySelector<HTMLElement>(".yui-row__sub")!;
    expect(sub.textContent).toBe("저장된 키가 없어요. 필요 없으면 비워 두세요");
    // The field says so in copy, not by surfacing a secret.
    expect(input.placeholder).not.toContain("sk-");

    act(() => qc.dispose());
  });

  it("reflects an existing override as a masked value and 'saved' sublabel", () => {
    const chatKeySettings = createChatKeySettings();
    chatKeySettings.setApiKey("sk-secret-123");
    const qc = buildQc({ chatKeySettings });
    qc.open();

    const input = chatKeyInput(qc);
    // Value is present (so edits round-trip) but the field is masked.
    expect(input.value).toBe("sk-secret-123");
    expect(input.type).toBe("password");
    const sub = input
      .closest<HTMLDivElement>(".yui-input-row")!
      .querySelector<HTMLElement>(".yui-row__sub")!;
    expect(sub.textContent).not.toContain("저장된 키가 없어요");

    act(() => qc.dispose());
  });

  it("does not persist intermediate prefixes per keystroke", () => {
    const chatKeySettings = createChatKeySettings();
    const setSpy = vi.spyOn(chatKeySettings, "setApiKey");
    const clearSpy = vi.spyOn(chatKeySettings, "clear");
    const qc = buildQc({ chatKeySettings });
    qc.open();

    const input = chatKeyInput(qc);
    for (const v of ["s", "sk", "sk-", "sk-typed-456"]) {
      fireEvent.input(input, { target: { value: v } });
    }
    // No prefix ever reaches the store while typing.
    expect(setSpy).not.toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();
    expect(chatKeySettings.get().apiKey).toBe("");

    act(() => qc.dispose());
  });

  it("commits the full key once on blur", () => {
    const chatKeySettings = createChatKeySettings();
    const setSpy = vi.spyOn(chatKeySettings, "setApiKey");
    const qc = buildQc({ chatKeySettings });
    qc.open();

    const input = chatKeyInput(qc);
    fireEvent.input(input, { target: { value: "sk-typed-456" } });
    // Nothing persisted from typing alone.
    expect(setSpy).not.toHaveBeenCalled();

    fireEvent.blur(input);
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledWith("sk-typed-456");
    expect(chatKeySettings.get().apiKey).toBe("sk-typed-456");

    act(() => qc.dispose());
  });

  it("blurring an emptied field calls clear() (empty = no override)", () => {
    const chatKeySettings = createChatKeySettings();
    chatKeySettings.setApiKey("sk-secret-123");
    const clearSpy = vi.spyOn(chatKeySettings, "clear");
    const qc = buildQc({ chatKeySettings });
    qc.open();

    const input = chatKeyInput(qc);
    fireEvent.input(input, { target: { value: "" } });
    // Emptying alone does not clear the override.
    expect(clearSpy).not.toHaveBeenCalled();

    fireEvent.blur(input);
    expect(clearSpy).toHaveBeenCalled();
    expect(chatKeySettings.get().apiKey).toBe("");

    act(() => qc.dispose());
  });

  it("flushes a dirty typed key once on Escape (never before it)", () => {
    const chatKeySettings = createChatKeySettings();
    const setSpy = vi.spyOn(chatKeySettings, "setApiKey");
    const qc = buildQc({ chatKeySettings, onCloseWindow: vi.fn() });
    qc.open();

    const input = chatKeyInput(qc);
    fireEvent.input(input, { target: { value: "sk-unblurred-789" } });
    // Typing without blur persists nothing yet.
    expect(setSpy).not.toHaveBeenCalled();

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledWith("sk-unblurred-789");
    expect(chatKeySettings.get().apiKey).toBe("sk-unblurred-789");

    act(() => qc.dispose());
  });

  it("flushes a dirty typed key on dispose() without a prior blur", () => {
    const chatKeySettings = createChatKeySettings();
    const setSpy = vi.spyOn(chatKeySettings, "setApiKey");
    const qc = buildQc({ chatKeySettings });
    qc.open();

    const input = chatKeyInput(qc);
    fireEvent.input(input, { target: { value: "sk-disposed-654" } });
    expect(setSpy).not.toHaveBeenCalled();

    act(() => qc.dispose());
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledWith("sk-disposed-654");
    expect(chatKeySettings.get().apiKey).toBe("sk-disposed-654");
  });

  it("emptying a set key then Escape clears the override", () => {
    const chatKeySettings = createChatKeySettings();
    chatKeySettings.setApiKey("sk-secret-123");
    const clearSpy = vi.spyOn(chatKeySettings, "clear");
    const qc = buildQc({ chatKeySettings, onCloseWindow: vi.fn() });
    qc.open();

    const input = chatKeyInput(qc);
    fireEvent.input(input, { target: { value: "" } });
    // Emptying without blur does not clear yet.
    expect(clearSpy).not.toHaveBeenCalled();

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(clearSpy).toHaveBeenCalled();
    expect(chatKeySettings.get().apiKey).toBe("");

    act(() => qc.dispose());
  });

  it("Escape does not commit when no typing occurred", () => {
    const chatKeySettings = createChatKeySettings();
    chatKeySettings.setApiKey("sk-secret-123");
    const setSpy = vi.spyOn(chatKeySettings, "setApiKey");
    const clearSpy = vi.spyOn(chatKeySettings, "clear");
    const qc = buildQc({ chatKeySettings, onCloseWindow: vi.fn() });
    qc.open();

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(setSpy).not.toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();
    expect(chatKeySettings.get().apiKey).toBe("sk-secret-123");

    act(() => qc.dispose());
  });

  it("a dedicated clear button empties the field and the store", () => {
    const chatKeySettings = createChatKeySettings();
    chatKeySettings.setApiKey("sk-secret-123");
    const qc = buildQc({ chatKeySettings });
    qc.open();

    fireEvent.click(
      chatKeyInput(qc)
        .closest(".yui-input-row")!
        .querySelector<HTMLButtonElement>(".yui-chatkey__clear")!,
    );
    expect(chatKeySettings.get().apiKey).toBe("");
    expect(chatKeyInput(qc).value).toBe("");

    act(() => qc.dispose());
  });

  it("the show/hide toggle flips the input between password and text", () => {
    const qc = buildQc();
    qc.open();

    const input = chatKeyInput(qc);
    const toggle = input
      .closest<HTMLElement>(".yui-input-row")!
      .querySelector<HTMLButtonElement>(".yui-chatkey__toggle")!;
    expect(input.type).toBe("password");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    expect(input.type).toBe("text");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(toggle);
    expect(input.type).toBe("password");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    act(() => qc.dispose());
  });

  it("subscribes to the store so cross-window edits reflect into the field", () => {
    const chatKeySettings = createChatKeySettings();
    const qc = buildQc({ chatKeySettings });
    qc.open();

    act(() => chatKeySettings.setApiKey("sk-from-other-window"));
    expect(chatKeyInput(qc).value).toBe("sk-from-other-window");

    act(() => chatKeySettings.clear());
    expect(chatKeyInput(qc).value).toBe("");

    act(() => qc.dispose());
  });

  it("reflects a cross-window chat API key change while the focused document is blurred and clears dirty state", () => {
    const chatKeySettings = createChatKeySettings();
    const setSpy = vi.spyOn(chatKeySettings, "setApiKey");
    const qc = buildQc({ chatKeySettings, onCloseWindow: vi.fn() });
    qc.open();

    const input = chatKeyInput(qc);
    input.focus();
    fireEvent.input(input, { target: { value: "sk-local-edit" } });
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    expect(document.activeElement).toBe(input);

    act(() => chatKeySettings.setApiKey("sk-from-other-window"));

    expect(input.value).toBe("sk-from-other-window");
    setSpy.mockClear();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(setSpy).not.toHaveBeenCalled();

    act(() => qc.dispose());
  });

  it("never writes the key value into the DOM text or attributes", () => {
    const chatKeySettings = createChatKeySettings();
    chatKeySettings.setApiKey("sk-secret-123");
    const qc = buildQc({ chatKeySettings });
    qc.open();

    const row = chatKeyInput(qc).closest<HTMLDivElement>(".yui-input-row")!;
    // The secret may live only in input.value — never in rendered text or other attrs.
    expect(row.textContent).not.toContain("sk-secret-123");
    expect(row.innerHTML).not.toContain("sk-secret-123");

    act(() => qc.dispose());
  });

  // ── STT / TTS API key rows (mirror the chat key, own stores) ────────────────

  function keyInput(qc: { el: HTMLElement }, prefix: string): HTMLInputElement {
    return qc.el.querySelector<HTMLInputElement>(
      `.yui-input-row[data-key-prefix="${prefix}"] .yui-chatkey__input`,
    )!;
  }

  it("renders a masked STT key row on the Listening page wired to the stt store", () => {
    const sttKeySettings = createSttKeySettings({ storage: inMemoryApiKeyStorage() });
    const setSpy = vi.spyOn(sttKeySettings, "setApiKey");
    const clearSpy = vi.spyOn(sttKeySettings, "clear");
    const qc = buildQc({ sttKeySettings });
    qc.open();

    const input = keyInput(qc, "sttkey");
    expect(input.type).toBe("password");
    expect(qc.el.querySelector("#yui-panel-voice")!.contains(input)).toBe(true);
    expect(qc.el.querySelector('.yui-svc[data-svc="stt"]')!.contains(input)).toBe(false);

    act(() => sttKeySettings.setApiKey("sk-stt-elsewhere"));
    expect(input.value).toBe("sk-stt-elsewhere");

    fireEvent.input(input, { target: { value: "sk-stt-abc" } });
    fireEvent.blur(input);
    expect(setSpy).toHaveBeenCalledWith("sk-stt-abc");
    expect(sttKeySettings.get().apiKey).toBe("sk-stt-abc");

    act(() =>
      qc.el
        .querySelector<HTMLButtonElement>(
          '.yui-input-row[data-key-prefix="sttkey"] .yui-chatkey__clear',
        )!
        .click(),
    );
    expect(clearSpy).toHaveBeenCalled();
    expect(sttKeySettings.get().apiKey).toBe("");

    act(() => qc.dispose());
  });

  it("renders a masked TTS key row in the TTS section wired to the tts store", () => {
    const ttsKeySettings = createTtsKeySettings({ storage: inMemoryApiKeyStorage() });
    const setSpy = vi.spyOn(ttsKeySettings, "setApiKey");
    const clearSpy = vi.spyOn(ttsKeySettings, "clear");
    const qc = buildQc({ ttsKeySettings });
    qc.open();

    const input = keyInput(qc, "ttskey");
    expect(input.type).toBe("password");
    expect(qc.el.querySelector('#yui-panel-voice .yui-svc[data-svc="tts"]')!.contains(input)).toBe(
      true,
    );

    fireEvent.input(input, { target: { value: "sk-tts-xyz" } });
    fireEvent.blur(input);
    expect(setSpy).toHaveBeenCalledWith("sk-tts-xyz");
    expect(ttsKeySettings.get().apiKey).toBe("sk-tts-xyz");

    fireEvent.click(
      qc.el.querySelector<HTMLButtonElement>(
        '.yui-input-row[data-key-prefix="ttskey"] .yui-chatkey__clear',
      )!,
    );
    expect(clearSpy).toHaveBeenCalled();
    expect(ttsKeySettings.get().apiKey).toBe("");

    act(() => qc.dispose());
  });

  it("the three key rows are independent: editing chat does not touch stt/tts", () => {
    const sttKeySettings = createSttKeySettings({ storage: inMemoryApiKeyStorage() });
    const ttsKeySettings = createTtsKeySettings({ storage: inMemoryApiKeyStorage() });
    const qc = buildQc({ sttKeySettings, ttsKeySettings });
    qc.open();

    const chat = keyInput(qc, "chatkey");
    fireEvent.input(chat, { target: { value: "sk-chat-only" } });
    fireEvent.blur(chat);

    expect(sttKeySettings.get().apiKey).toBe("");
    expect(ttsKeySettings.get().apiKey).toBe("");

    act(() => qc.dispose());
  });

  // ── TTS section: one provider select over shared fields ───────────────────

  it("carries no per-provider sub-views", () => {
    const qc = buildQc();
    qc.open();

    expect(qc.el.querySelector(".yui-tts-type")).toBeNull();
    expect(qc.el.querySelector(".yui-tts-irodori")).toBeNull();
    expect(qc.el.querySelector(".yui-tts-openai")).toBeNull();

    act(() => qc.dispose());
  });

  it("shows the TTS URL row and the TTS key row together, and the speaker picker on the Voice page", () => {
    const qc = buildQc();
    qc.open();

    const tts = qc.el.querySelector<HTMLElement>('#yui-panel-voice .yui-svc[data-svc="tts"]')!;
    expect(tts.querySelector('.yui-input-row[data-ep-field="tts_base_url"]')).not.toBeNull();
    expect(tts.querySelector('[data-key-prefix="ttskey"]')).not.toBeNull();
    expect(qc.el.querySelector("#yui-panel-voice .yui-spk-scroll")).not.toBeNull();

    act(() => qc.dispose());
  });

  it("leaves the speaker controls live, with no hint saying they are inactive", () => {
    const qc = buildQc();
    qc.open();

    expect(qc.el.querySelector(".yui-spks-hint")).toBeNull();
    expect(qc.el.querySelector<HTMLButtonElement>(".yui-spk--add")!.disabled).toBe(false);

    act(() => qc.dispose());
  });

  // ── Chat API type (chat_api) dropdown ───────────────────────────────────────

  function chatTypeSelect(qc: { el: HTMLElement }): HTMLButtonElement {
    return qc.el.querySelector<HTMLButtonElement>(".yui-chat-type")!;
  }

  it("renders an interactive Chat-API dropdown (chat_completions/websocket) in the Chat section", async () => {
    const qc = buildQc({ getDefaultChatApi: () => "chat_completions" });
    qc.open();

    const sel = chatTypeSelect(qc);
    expect(sel).not.toBeNull();
    expect(
      qc.el.querySelector('#yui-panel-connection .yui-svc[data-svc="chat"]')!.contains(sel),
    ).toBe(true);
    expect(sel.classList.contains("yui-select--single")).toBe(false);
    expect(sel.disabled).toBe(false);
    expect(await optionNames(sel)).toEqual([
      "Chat Completions · 기록을 YUI가 보냄",
      "WebSocket · 연결 유지",
    ]);

    act(() => qc.dispose());
  });

  it("reflects the effective chat_api on the dropdown: bundled default when no override", () => {
    const qc = buildQc({ getDefaultChatApi: () => "chat_completions" });
    qc.open();
    expect(chatTypeSelect(qc).textContent).toBe("Chat Completions");
    act(() => qc.dispose());
  });

  it("reflects the effective chat_api on the dropdown: override wins over the default", () => {
    endpointsSettings.set({ chat_api: "chat_completions" });
    const qc = buildQc({ getDefaultChatApi: () => "websocket" });
    qc.open();
    expect(chatTypeSelect(qc).textContent).toBe("Chat Completions");
    act(() => qc.dispose());
  });

  it("falls back to 'chat_completions' when no override and no default is available", () => {
    const qc = buildQc();
    qc.open();
    expect(chatTypeSelect(qc).textContent).toBe("Chat Completions");
    act(() => qc.dispose());
  });

  it("selecting 'chat_completions' persists the override and updates the summary hint", async () => {
    const qc = buildQc({ getDefaultChatApi: () => "websocket" });
    qc.open();

    await pickOption(chatTypeSelect(qc), "Chat Completions · 기록을 YUI가 보냄");
    expect(endpointsSettings.get().chat_api).toBe("chat_completions");

    const hint = qc.el.querySelector<HTMLElement>(".yui-chat-summary-hint")!;
    expect(hint.textContent).toBe("Chat Completions");

    act(() => qc.dispose());
  });

  // ── Chat provider preset dropdown (chat_base_url autofill) ──────────────────

  function chatPresetSelect(qc: { el: HTMLElement }): HTMLButtonElement {
    return qc.el.querySelector<HTMLButtonElement>(".yui-chat-preset")!;
  }
  function chatUrlInput(qc: { el: HTMLElement }): HTMLInputElement {
    return qc.el.querySelector<HTMLInputElement>("#yui-ep-chat_base_url")!;
  }
  function chatModelInput(qc: { el: HTMLElement }): HTMLInputElement {
    return qc.el.querySelector<HTMLInputElement>("#yui-ep-chat_model")!;
  }

  it("lists the two agents and Custom in the provider-preset dropdown", async () => {
    const qc = buildQc();
    qc.open();

    const sel = chatPresetSelect(qc);
    expect(sel).not.toBeNull();
    expect(
      qc.el.querySelector('#yui-panel-connection .yui-svc[data-svc="chat"]')!.contains(sel),
    ).toBe(true);
    expect(sel.classList.contains("yui-select")).toBe(true);
    expect(sel.disabled).toBe(false);
    // Brand names are not localized.
    expect(await optionNames(sel)).toEqual(["OpenClaw", "Hermes Agent", "직접 입력"]);

    act(() => qc.dispose());
  });

  it.each([
    ["OpenClaw", "http://127.0.0.1:18647"],
    ["Hermes Agent", "http://127.0.0.1:8646"],
  ] as const)("selecting the %s preset fills its socket address and switches the chat type to WebSocket", async (name, url) => {
    endpointsSettings.set({ chat_base_url: "", chat_model: "", chat_api: "chat_completions" });
    const qc = buildQc();
    qc.open();

    await pickOption(chatPresetSelect(qc), name);

    expect(endpointsSettings.get()).toMatchObject({
      chat_base_url: url,
      chat_model: "",
      chat_api: "websocket",
    });
    expect(chatUrlInput(qc).value).toBe(url);
    expect(chatPresetSelect(qc).textContent).toBe(name);

    act(() => qc.dispose());
    qc.el.remove();
  });

  it.each([
    ["websocket", "OpenClaw"],
    ["chat_completions", "직접 입력"],
  ])("the OpenClaw address on %s reads %s", (api, shown) => {
    endpointsSettings.set({ chat_base_url: "http://127.0.0.1:18647", chat_api: api });
    const qc = buildQc();
    qc.open();

    expect(chatPresetSelect(qc).textContent).toBe(shown);

    act(() => qc.dispose());
  });

  it("selecting a preset without a model leaves the chat model unchanged", async () => {
    endpointsSettings.set({ chat_base_url: "", chat_model: "gpt-4o-mini", chat_api: "" });
    const qc = buildQc();
    qc.open();

    await pickOption(chatPresetSelect(qc), "OpenClaw");

    expect(endpointsSettings.get().chat_model).toBe("gpt-4o-mini");
    expect(chatModelInput(qc).value).toBe("gpt-4o-mini");

    act(() => qc.dispose());
  });

  it("flips the preset dropdown to Custom when the chat base URL is edited by hand", async () => {
    const qc = buildQc();
    qc.open();

    const sel = chatPresetSelect(qc);
    await pickOption(sel, "OpenClaw");
    expect(sel.textContent).toBe("OpenClaw");

    const input = chatUrlInput(qc);
    fireEvent.input(input, { target: { value: "http://localhost:9999/v1" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(sel.textContent).toBe("직접 입력");
    expect(endpointsSettings.get().chat_base_url).toBe("http://localhost:9999/v1");

    act(() => qc.dispose());
  });

  it("shows Custom on open when the stored chat base URL is a former preset's", () => {
    endpointsSettings.set({
      chat_base_url: "https://generativelanguage.googleapis.com/v1beta/openai",
      chat_api: "chat_completions",
    });
    const qc = buildQc();
    qc.open();
    expect(chatPresetSelect(qc).textContent).toBe("직접 입력");
    act(() => qc.dispose());
  });

  it("shows Custom on open when the stored chat base URL matches no preset", () => {
    endpointsSettings.set({ chat_base_url: "http://localhost:8643/v1" });
    const qc = buildQc();
    qc.open();
    expect(chatPresetSelect(qc).textContent).toBe("직접 입력");
    act(() => qc.dispose());
  });

  it("shows Custom on open when no chat base URL override is stored", () => {
    const qc = buildQc();
    qc.open();
    expect(chatPresetSelect(qc).textContent).toBe("직접 입력");
    act(() => qc.dispose());
  });

  it("selecting Custom leaves the chat base URL untouched", async () => {
    endpointsSettings.set({ chat_base_url: "http://127.0.0.1:18647", chat_api: "websocket" });
    const qc = buildQc();
    qc.open();

    const sel = chatPresetSelect(qc);
    expect(sel.textContent).toBe("OpenClaw");
    await pickOption(sel, "직접 입력");

    expect(endpointsSettings.get().chat_base_url).toBe("http://127.0.0.1:18647");
    expect(chatUrlInput(qc).value).toBe("http://127.0.0.1:18647");

    act(() => qc.dispose());
  });

  it.each([
    ["the STT address", "#yui-ep-stt_base_url", "http://localhost:5517"],
    ["the TTS address", "#yui-ep-tts_base_url", "http://127.0.0.1:8088"],
    ["the TTS key", "#yui-ttskey-input", "tts-key-5521"],
  ])("commits a pending edit of %s when the window closes without a change event", (_, field, value) => {
    const ttsKeySettings = createTtsKeySettings({ storage: inMemoryApiKeyStorage() });
    const qc = buildQc({ onCloseWindow: vi.fn(), ttsKeySettings });
    qc.open();
    const stored = () =>
      field === "#yui-ttskey-input"
        ? ttsKeySettings.get().apiKey
        : field === "#yui-ep-stt_base_url"
          ? sttServerSettings.get().stt_base_url
          : endpointsSettings.get().tts_base_url;

    fireEvent.input(qc.el.querySelector<HTMLInputElement>(field)!, { target: { value } });
    expect(stored()).toBe("");

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(stored()).toBe(value);

    act(() => qc.dispose());
  });

  it.each([
    [
      "before the panel mounted: Set it by hand opens with the page, and entering reads",
      true,
      1,
      1,
    ],
    [
      "after the panel mounted: entering reads nothing, and opening Set it by hand reads",
      false,
      0,
      1,
    ],
  ])("reads the model list for a server set by hand %s", async (_, before, onEntry, onOpen) => {
    const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
    const calls: string[] = [];
    const fetchImpl: typeof globalThis.fetch = (url) => {
      calls.push(String(url));
      return Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    };
    const setServer = () => endpointsSettings.set({ chat_base_url: "http://localhost:8080/v1" });
    if (before) setServer();
    const qc = buildQc({
      getFetch: async () => fetchImpl,
      getChatApiKey: async () => "key-1",
    });
    qc.open();
    if (!before) act(setServer);

    fireEvent.click(qc.el.querySelector<HTMLButtonElement>("#yui-tab-connection")!);
    await tick();
    await tick();
    expect(calls).toHaveLength(onEntry);

    act(() => {
      qc.el.querySelector<HTMLDetailsElement>("details.yui-conn-hand")!.open = true;
    });
    await tick();
    await tick();
    expect(calls).toEqual(Array(onOpen).fill("http://localhost:8080/v1/models"));

    act(() => qc.dispose());
  });
});
