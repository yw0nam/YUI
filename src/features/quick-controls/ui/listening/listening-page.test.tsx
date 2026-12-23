// @vitest-environment jsdom
/**
 * listening-page.test.tsx — the Listening page renders the voice switch, the STT server, the STT key,
 * the silence slider, the barge-in and bubble switches and the pronunciation list, and drives their stores.
 */

import { fireEvent, within } from "@testing-library/react";
import { act, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../../contract";
import type { ServerCheck } from "../../../../io/http/server-check";
import type { Logger } from "../../../../logger";
import {
  type BubbleDisplaySettingsStore,
  createBubbleDisplaySettings,
} from "../../../../settings/appearance/bubble-display-settings";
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
import { defaultQcArgs, inMemoryApiKeyStorage, pressSlider, renderPage } from "../test-helpers";
import { createListeningPage } from "./listening-page";

type RenderedPage = ReturnType<typeof renderPage<ReturnType<typeof createListeningPage>>>;

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pages: { unmount(): void }[] = [];

function build({
  showVoiceInput = true,
  pushToTalkRow,
  checkSttServer,
  getEndpoints,
  getSttServerDefaults,
  bubbleDisplaySettings,
}: {
  showVoiceInput?: boolean;
  pushToTalkRow?: (goToSttUrl: () => void) => ReactNode;
  checkSttServer?: () => Promise<ServerCheck | null>;
  getEndpoints?: () => EndpointsConfig | null;
  getSttServerDefaults?: () => SttServerOverrides | undefined;
  bubbleDisplaySettings?: BubbleDisplaySettingsStore;
} = {}) {
  const voiceStatus = createVoiceInputStatus();
  const vad = createVadSettings({ storage: { load: () => null, save: () => {} } });
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
  const sttKeySettings = createSttKeySettings({ storage: inMemoryApiKeyStorage() });
  const endpointsSettings = createEndpointsSettings();
  const sttServerSettings = createSttServerSettings();
  const page = renderPage(
    createListeningPage({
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
      bubbleDisplaySettings,
      log,
    }),
  );
  pages.push(page);
  return {
    page,
    log,
    voiceStatus,
    vad,
    sttKeySettings,
    endpointsSettings,
    sttServerSettings,
    voiceSwitch: page.el.querySelector<HTMLButtonElement>(".yui-voice-switch"),
    keyInput: page.el.querySelector<HTMLInputElement>(".yui-chatkey__input")!,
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

    expect(
      voiceSwitch
        ?.closest(".yui-row")
        ?.querySelector(".yui-row__label [data-icon]")
        ?.getAttribute("data-icon"),
    ).toBe("mic");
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
    expect(voiceGroup!.children[1]).toBe(row);
    fireEvent.click(row!);
    expect(document.activeElement?.id).toBe("yui-ep-stt_base_url");

    const withoutRow = build();
    const plainGroup = withoutRow.voiceSwitch!.closest(".yui-group")!;
    expect(plainGroup.querySelector('[data-testid="ptt-row"]')).toBeNull();
    expect(plainGroup.children.length).toBe(1);
  });
});

describe("createListeningPage — voice silence slider", () => {
  beforeEach(() => setLocale("ko"));

  function sliderOf(page: RenderedPage): HTMLInputElement {
    return within(page.el).getByRole<HTMLInputElement>("slider", { name: "침묵 기준" });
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
    const value = slider.closest(".yui-gain")!.querySelector<HTMLElement>(".yui-gain__value")!;
    expect(value.textContent).toBe("1500 ms");
  });

  it("dragging the slider calls vad.setSilenceMs, updates the readout and logs the commit", () => {
    const { page, vad, log } = build();
    const setSpy = vi.spyOn(vad, "setSilenceMs");

    const slider = sliderOf(page);
    fireEvent.change(slider, { target: { value: "2000" } });

    expect(setSpy).toHaveBeenCalledWith(2000);
    expect(log.info).toHaveBeenCalledWith("vad_silence_change", { silenceMs: 2000 });
    expect(vad.get().silenceMs).toBe(2000);
    const value = slider.closest(".yui-gain")!.querySelector<HTMLElement>(".yui-gain__value")!;
    expect(value.textContent).toBe("2000 ms");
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
    const toggle = page.el.querySelector<HTMLButtonElement>(".yui-chatkey__toggle")!;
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

  it("shows the bundled STT server as the fields' placeholders", () => {
    const { page } = build({
      getSttServerDefaults: () => ({
        stt_base_url: "http://localhost:5517/v1",
        stt_model: "whisper-1",
        stt_language: "ja",
      }),
    });

    const placeholder = (id: string) =>
      page.el.querySelector<HTMLInputElement>(`#yui-ep-${id}`)!.placeholder;
    expect([
      placeholder("stt_base_url"),
      placeholder("stt_model"),
      placeholder("stt_language"),
    ]).toEqual(["http://localhost:5517/v1", "whisper-1", "ja"]);
  });

  it("offers Auto / en / ja for the STT language field and says an empty field auto-detects", () => {
    const { page } = build();

    const lang = page.el.querySelector<HTMLInputElement>("#yui-ep-stt_language")!;
    const options = [
      ...page.el.querySelectorAll<HTMLOptionElement>(`#${lang.getAttribute("list")} option`),
    ];
    expect(options.map((o) => o.value)).toEqual(["auto", "en", "ja"]);
    const sub = page.el.querySelector('[data-ep-field="stt_language"] .yui-row__sub');
    expect(sub?.textContent).toBe(t("endpoints.stt_language.sub"));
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

    act(() => page.entered());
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

  it("renders as the last section of the Listening page", () => {
    const qc = createQuickControls(defaultQcArgs(mount));
    const reading = qc.el.querySelector("#yui-panel-voice .yui-reading")!;
    const listening = reading.closest(".yui-tab-stack")!;
    expect(reading).toBe(listening.querySelector(".yui-sec:last-child"));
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

describe("createListeningPage — bubble display radio group", () => {
  it("choosing a Bubble display mode updates the store and logs bubble_display_change", () => {
    const bubbleDisplaySettings = createBubbleDisplaySettings();
    const { page, log } = build({ bubbleDisplaySettings });

    const voiceOnly = page.el.querySelector<HTMLButtonElement>(
      '.yui-bubble-display [role="radio"][data-mode="voice_only"]',
    );
    expect(voiceOnly).not.toBeNull();
    act(() => voiceOnly!.click());

    expect(bubbleDisplaySettings.get().mode).toBe("voice_only");
    expect(log.info).toHaveBeenCalledWith("bubble_display_change", { mode: "voice_only" });
  });
});
