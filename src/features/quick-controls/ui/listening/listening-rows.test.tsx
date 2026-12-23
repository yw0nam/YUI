// @vitest-environment jsdom
/**
 * listening-rows.test.tsx — the Voice tab renders the mic switch, the STT server, the STT key,
 * the silence slider, the barge-in switch and the pronunciation list, and drives their stores.
 */

import { fireEvent, within } from "@testing-library/react";
import { act, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../../contract";
import type { ServerCheck } from "../../../../io/http/server-check";
import { createSttKeySettings } from "../../../../settings/backend/api-key-settings";
import { createEndpointsSettings } from "../../../../settings/backend/endpoints-settings";
import {
  createSttServerSettings,
  type SttServerOverrides,
} from "../../../../settings/backend/stt-server-settings";
import { createReadingsSettings } from "../../../../settings/voice/readings-settings";
import {
  createVadSettings,
  VAD_SILENCE_DEFAULT,
  VAD_SILENCE_MIN,
} from "../../../../settings/voice/vad-settings";
import { createVoiceInputStatus } from "../../../../ui/chips/voice-input-status";
import { setLocale, t } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs, inMemoryApiKeyStorage, pressSlider } from "../test-helpers";

interface RenderedPage {
  el: HTMLElement;
  close(): void;
  unmount(): void;
  entered(): void;
}

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pages: { unmount(): void }[] = [];

function build({
  showVoiceInput = true,
  pushToTalkRow,
  checkSttServer,
  getEndpoints,
  getSttServerDefaults,
}: {
  showVoiceInput?: boolean;
  pushToTalkRow?: (goToSttUrl: () => void) => ReactNode;
  checkSttServer?: () => Promise<ServerCheck | null>;
  getEndpoints?: () => EndpointsConfig | null;
  getSttServerDefaults?: () => SttServerOverrides | undefined;
} = {}) {
  const voiceStatus = createVoiceInputStatus();
  const vad = createVadSettings({ storage: { load: () => null, save: () => {} } });
  const sttKeySettings = createSttKeySettings({ storage: inMemoryApiKeyStorage() });
  const endpointsSettings = createEndpointsSettings();
  const sttServerSettings = createSttServerSettings();
  const mount = document.body.appendChild(document.createElement("div"));
  const qc = createQuickControls({
    ...defaultQcArgs(mount),
    showVoiceInput,
    pushToTalkRow,
    voiceStatus,
    vad,
    sttKeySettings,
    sttServerSettings,
    getSttServerDefaults,
    checkSttServer,
    getEndpoints,
    readingsSettings: createReadingsSettings({
      storage: { load: () => ({ text: "" }), save: () => {} },
    }),
    onCloseWindow: vi.fn(),
  });
  qc.open({ page: "voice" });
  const page: RenderedPage & { qc: typeof qc } = {
    el: qc.el,
    qc,
    close: () => {
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
    },
    unmount: () => {
      act(() => qc.dispose());
    },
    entered: () => {
      act(() => qc.open({ page: "voice" }));
    },
  };
  pages.push(page);
  return {
    page,
    log: null,
    voiceStatus,
    vad,
    sttKeySettings,
    endpointsSettings,
    sttServerSettings,
    voiceSwitch: page.el.querySelector<HTMLButtonElement>(".yui-voice-switch"),
    keyInput: page.el.querySelector<HTMLInputElement>(
      '[data-key-prefix="sttkey"] .yui-chatkey__input',
    )!,
    slider: page.el.querySelector<HTMLInputElement>(".yui-vad__slider input")!,
  };
}

function close(page: RenderedPage): void {
  act(() => page.unmount());
  pages.splice(pages.indexOf(page), 1);
}

afterEach(() => {
  act(() => {
    for (const page of pages.splice(0)) page.unmount();
  });
  document.body.innerHTML = "";
  setLocale("en");
  vi.restoreAllMocks();
});

describe("createListeningPage — voice input", () => {
  it("the voice switch and the silence slider follow their stores", () => {
    const { page, voiceSwitch, voiceStatus, vad, slider } = build();

    expect(voiceSwitch?.closest(".yui-row")?.querySelector(".yui-row__label")?.textContent).toBe(
      "Listen on the mic",
    );
    act(() => voiceStatus.set("listening"));
    expect(page.el.querySelector(".yui-voice-switch")!.getAttribute("aria-checked")).toBe("true");

    act(() => vad.setSilenceMs(VAD_SILENCE_MIN + 200));
    expect(slider.value).toBe(String(VAD_SILENCE_MIN + 200));
  });

  it("dispose stops the store following, the switch click and the slider input", () => {
    const { page, voiceStatus, vad, voiceSwitch, slider } = build();
    close(page);

    act(() => voiceStatus.set("listening"));
    expect(voiceSwitch!.getAttribute("aria-checked")).toBe("false");

    act(() => vad.setSilenceMs(VAD_SILENCE_MIN + 200));
    expect(slider.value).not.toBe(String(VAD_SILENCE_MIN + 200));

    act(() => voiceStatus.set("idle"));
    voiceSwitch!.click();
    expect(voiceStatus.get().state).toBe("idle");

    const before = vad.get().silenceMs;
    fireEvent.change(slider, { target: { value: String(VAD_SILENCE_MIN + 300) } });
    expect(vad.get().silenceMs).toBe(before);
  });

  it("renders pushToTalkRow in the voice group under the switch, and omits it without the dep", () => {
    const withRow = build({
      pushToTalkRow: (goToSttUrl) => (
        <button data-testid="ptt-row" type="button" onClick={goToSttUrl}>
          Push to talk
        </button>
      ),
    });
    const voiceGroup = withRow.voiceSwitch!.closest(".yui-group");
    expect(voiceGroup).not.toBeNull();
    const row = voiceGroup!.querySelector('[data-testid="ptt-row"]');
    expect(row).not.toBeNull();
    const shownChildren = [...voiceGroup!.children].filter((el) => !(el as HTMLElement).hidden);
    expect(shownChildren[1]).toBe(row);
    fireEvent.click(row!);
    expect(document.activeElement?.id).toBe("yui-ep-stt_base_url");

    const withoutRow = build();
    const plainGroup = withoutRow.voiceSwitch!.closest(".yui-group")!;
    expect(plainGroup.querySelector('[data-testid="ptt-row"]')).toBeNull();
    expect([...plainGroup.children].filter((el) => !(el as HTMLElement).hidden).length).toBe(1);
  });
});

describe("createListeningPage — voice silence slider", () => {
  beforeEach(() => setLocale("ko"));

  function sliderOf(page: RenderedPage): HTMLInputElement {
    return within(page.el).getByRole<HTMLInputElement>("slider", {
      name: "말이 끝났다고 보는 시간",
    });
  }

  it("renders the silence-window slider with min 500 / max 3000 / step 50", () => {
    const { page } = build();

    const slider = sliderOf(page);
    expect(slider).not.toBeNull();
    expect(slider.min).toBe("500");
    expect(slider.max).toBe("3000");
    expect(slider.step).toBe("50");
  });

  it("reflects the vad store value (default 1500 ms) on the readout", () => {
    const { page } = build();

    const slider = sliderOf(page);
    expect(slider.value).toBe(String(VAD_SILENCE_DEFAULT));
    const value = slider
      .closest(".yui-disclosure-row")!
      .querySelector<HTMLElement>(".yui-disclosure-row__value")!;
    expect(value.textContent).toBe("1.5초");
  });

  it("dragging the slider calls vad.setSilenceMs, updates the readout and logs the commit", () => {
    const { page, vad } = build();
    const setSpy = vi.spyOn(vad, "setSilenceMs");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});

    const slider = sliderOf(page);
    fireEvent.change(slider, { target: { value: "2000" } });

    expect(setSpy).toHaveBeenCalledWith(2000);
    expect(info).toHaveBeenCalledWith("[YUI][quick-controls] vad_silence_change", {
      silenceMs: 2000,
    });
    expect(vad.get().silenceMs).toBe(2000);
    const value = slider
      .closest(".yui-disclosure-row")!
      .querySelector<HTMLElement>(".yui-disclosure-row__value")!;
    expect(value.textContent).toBe("2초");
  });

  it("does NOT render the legacy voice details (세부 설정) block", () => {
    const { page } = build();
    expect(page.el.querySelector(".yui-voice-details")).toBeNull();
    expect(page.el.querySelector(".yui-voice-status")).toBeNull();
    expect(page.el.querySelector(".yui-setting-grid")).toBeNull();
  });

  it("retains a working silence slider without a voice switch", () => {
    const { page, vad, voiceSwitch } = build({ showVoiceInput: false });
    expect(voiceSwitch).toBeNull();

    const slider = sliderOf(page);
    fireEvent.change(slider, { target: { value: "2000" } });
    expect(vad.get().silenceMs).toBe(2000);
  });
});

describe("createListeningPage — STT key row", () => {
  it("holds a typed draft until blur, then shows the stored, trimmed value", () => {
    const { sttKeySettings, keyInput } = build();

    fireEvent.input(keyInput, { target: { value: " sk-a " } });
    expect(sttKeySettings.get().apiKey).toBe("");

    fireEvent.blur(keyInput);
    expect(sttKeySettings.get().apiKey).toBe("sk-a");
    expect(keyInput.value).toBe("sk-a");
  });

  it("commits a typed draft on close", () => {
    const { page, sttKeySettings, keyInput } = build();

    fireEvent.input(keyInput, { target: { value: "sk-close" } });
    act(() => page.close());
    expect(sttKeySettings.get().apiKey).toBe("sk-close");
  });

  it("the panel's teardown commits a typed draft", () => {
    const mount = document.body.appendChild(document.createElement("div"));
    const sttKeySettings = createSttKeySettings({ storage: inMemoryApiKeyStorage() });
    const qc = createQuickControls({ ...defaultQcArgs(mount), sttKeySettings });
    const keyInput = qc.el.querySelector<HTMLInputElement>(
      "#yui-panel-voice .yui-input-row[data-key-prefix='sttkey'] .yui-chatkey__input",
    )!;

    fireEvent.input(keyInput, { target: { value: "sk-dispose" } });
    act(() => qc.dispose());
    expect(sttKeySettings.get().apiKey).toBe("sk-dispose");
  });

  it("shows the revealed key and keeps it showing across an unrelated re-render", () => {
    const { page, vad, keyInput } = build();
    const toggle = page.el.querySelector<HTMLButtonElement>(
      '[data-key-prefix="sttkey"] .yui-chatkey__toggle',
    )!;
    const bargeIn = page.el.querySelector<HTMLButtonElement>(".yui-bargein-switch")!;

    act(() => toggle.click());
    expect(keyInput.type).toBe("text");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    act(() => bargeIn.click());
    expect(vad.get().bargeIn).toBe(false);
    expect(keyInput.type).toBe("text");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("createListeningPage — STT server", () => {
  it("commits a typed STT server address on close", () => {
    const { page, sttServerSettings } = build();
    const url = page.el.querySelector<HTMLInputElement>("#yui-ep-stt_base_url");
    expect(url).not.toBeNull();

    fireEvent.input(url!, { target: { value: "http://127.0.0.1:5517/v1" } });
    expect(sttServerSettings.get().stt_base_url).toBe("");
    act(() => page.close());
    expect(sttServerSettings.get().stt_base_url).toBe("http://127.0.0.1:5517/v1");
  });

  it("persists stt_model to the STT server store and resets it with the STT service, leaving the STT key and the endpoint overrides", () => {
    const { page, endpointsSettings, sttServerSettings, sttKeySettings } = build();
    sttKeySettings.setApiKey("sk-stt-1");
    endpointsSettings.set({ chat_base_url: "https://chat.test/v1" });
    const model = page.el.querySelector<HTMLInputElement>("#yui-ep-stt_model")!;

    fireEvent.change(model, { target: { value: "whisper-large-v3-turbo" } });
    fireEvent.keyDown(model, { key: "Enter" });
    expect(sttServerSettings.get().stt_model).toBe("whisper-large-v3-turbo");
    sttServerSettings.set({ stt_base_url: "https://stt.test/v1", stt_language: "ja" });

    fireEvent.click(page.el.querySelector<HTMLButtonElement>('[data-svc-reset="stt"]')!);
    expect(sttServerSettings.get()).toEqual({ stt_base_url: "", stt_model: "", stt_language: "" });
    expect(model.value).toBe("");
    expect(sttKeySettings.get().apiKey).toBe("sk-stt-1");
    expect(endpointsSettings.get().chat_base_url).toBe("https://chat.test/v1");
  });

  it("shows the default placeholders on the STT fields", () => {
    const { page } = build();

    const placeholder = (id: string) =>
      page.el.querySelector<HTMLInputElement>(`#yui-ep-${id}`)!.placeholder;
    expect([
      placeholder("stt_base_url"),
      placeholder("stt_model"),
      placeholder("stt_language"),
    ]).toEqual(["Default", "Default", "Auto"]);
  });

  it("offers Auto / en / ja for the STT language field with Auto as its placeholder", () => {
    const { page } = build();

    const lang = page.el.querySelector<HTMLInputElement>("#yui-ep-stt_language")!;
    const options = [
      ...page.el.querySelectorAll<HTMLOptionElement>(`#${lang.getAttribute("list")} option`),
    ];
    expect(options.map((o) => o.value)).toEqual(["auto", "en", "ja"]);
    expect(lang.placeholder).toBe(t("endpoints.stt_language.auto"));
  });

  it("the STT line shows the server the check reached on entering the page", async () => {
    const checkSttServer = vi.fn(async (): Promise<ServerCheck | null> => ({ kind: "ok" }));
    const { page } = build({
      checkSttServer,
      getEndpoints: () => ({
        chat_base_url: "",
        stt_base_url: "https://stt.test/v1",
        tts_base_url: "",
      }),
    });

    await act(() => new Promise<void>((r) => setTimeout(r, 0)));
    await act(() => new Promise<void>((r) => setTimeout(r, 0)));

    const line = page.el.querySelector<HTMLElement>('[data-svc="stt"] .yui-chat-status')!;
    expect(line.hidden).toBe(false);
    expect(line.textContent).toContain(t("svc.server_connected", { host: "stt.test" }));
    expect(checkSttServer).toHaveBeenCalledOnce();
  });

  it("the panel's teardown lands a typed STT server field", () => {
    const mount = document.body.appendChild(document.createElement("div"));
    const args = defaultQcArgs(mount);
    const qc = createQuickControls(args);
    qc.open({ page: "voice" });
    const model = qc.el.querySelector<HTMLInputElement>("#yui-panel-voice #yui-ep-stt_model");
    expect(model).not.toBeNull();

    fireEvent.input(model!, { target: { value: "whisper-large-v3-turbo" } });
    act(() => qc.dispose());
    expect(args.sttServerSettings.get().stt_model).toBe("whisper-large-v3-turbo");
  });
});

describe("createQuickControls — pronunciation list placement", () => {
  let mount: HTMLElement;

  beforeEach(() => {
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    mount = document.createElement("div");
    document.body.appendChild(mount);
    setLocale("en");
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("renders as the last row of the listening server group in Advanced", () => {
    const qc = createQuickControls(defaultQcArgs(mount));
    const reading = qc.el.querySelector("#yui-panel-voice .yui-reading")!;
    const group = reading.closest(".yui-group")!;
    expect(reading.parentElement).toBe(group);
    expect(reading).toBe(group.lastElementChild);
    expect(reading.closest(".yui-tabadvanced__fold")).not.toBeNull();
    act(() => qc.dispose());
  });
});

describe("createQuickControls — silence slider", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("takes a pointer press on its track in the panel", () => {
    const mount = document.body.appendChild(document.createElement("div"));
    const vad = createVadSettings({ storage: { load: () => null, save: () => {} } });
    const qc = createQuickControls({ ...defaultQcArgs(mount), vad });
    const slider = qc.el.querySelector<HTMLInputElement>(".yui-vad__slider input")!;

    pressSlider(slider, 0.6).release();

    expect(vad.get().silenceMs).toBe(2000);
    act(() => qc.dispose());
  });
});
