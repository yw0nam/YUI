// @vitest-environment jsdom
/**
 * voice-server-row.test.tsx — the Voice page's Voice server section in the panel: turning voice on
 * before any chat server, the set state and its server line, the TTS provider select, and the TTS
 * drafts the panel's teardown lands.
 */

import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../../../contract";
import type { ServerCheck } from "../../../../../io/http/server-check";
import { endpointDefaultsFromConfig } from "../../../../../settings/backend/endpoints-settings";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs, makeVoiceOutput, optionNames, pickOption } from "../../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VOICES = {
  en: { id: "c2536221a1c141ceae2d11fe15503858", name: "Shinobu" },
  ja: { id: "d1a1a920956c40c0bac4ef6a92c92a20", name: "Tokai Teio" },
  ko: { id: "79a8364e57844ba5a463dbf3d29ce99c", name: "Sylvia" },
};

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

describe("createQuickControls — the Voice server section", () => {
  let mount: HTMLElement;
  const mounted: ReturnType<typeof createQuickControls>[] = [];

  beforeEach(() => {
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    globalThis.localStorage?.clear();
    setLocale("en");
    mount = document.body.appendChild(document.createElement("div"));
  });

  afterEach(() => {
    act(() => {
      while (mounted.length > 0) mounted.pop()?.dispose();
    });
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  /** Dispose a panel mid-test and keep afterEach from disposing it again. */
  function disposeNow(qc: ReturnType<typeof createQuickControls>) {
    const index = mounted.indexOf(qc);
    if (index >= 0) mounted.splice(index, 1);
    act(() => qc.dispose());
  }

  function build(
    set?: (args: ReturnType<typeof defaultQcArgs>) => void,
    extra: Partial<Parameters<typeof createQuickControls>[0]> = {},
  ) {
    const args = defaultQcArgs(mount);
    set?.(args);
    const ttsSettings = createFlagSettings(false);
    const getEndpoints = (): EndpointsConfig => ({
      chat_base_url: args.endpointsSettings.get().chat_base_url,
      stt_base_url: "",
      tts_base_url: args.endpointsSettings.get().tts_base_url,
    });
    const qc = createQuickControls({
      ...args,
      voiceOutput: makeVoiceOutput(ttsSettings),
      getDefaultVoices: () => VOICES,
      getEndpoints,
      getFetch: async () => async () => new Response('{"items":[]}', { status: 200 }),
      ...extra,
    });
    mounted.push(qc);
    qc.open({ page: "voice" });
    const voice = qc.el.querySelector<HTMLElement>("#yui-panel-voice")!;
    const shown = (selector: string) =>
      [...voice.querySelectorAll<HTMLElement>(selector)]
        .filter((el) => !el.closest("[hidden]"))
        .map((el) => el.textContent);
    return { qc, args, ttsSettings, voice, shown };
  }

  it("turns voice on with no chat server, says she speaks once her brain is connected, and links to Connection", async () => {
    const s = build();
    const input = s.voice.querySelector<HTMLInputElement>(".yui-voice-server #yui-voice-step-key");
    expect(input).not.toBeNull();
    expect(input!.closest("[hidden]")).toBeNull();

    act(() => {
      input!.value = "fish-key";
      s.voice.querySelector<HTMLButtonElement>(".yui-key-entry__action")!.click();
    });
    await settle();
    await settle();

    expect(s.args.endpointsSettings.get()).toMatchObject({
      chat_base_url: "",
      tts_provider: "fish",
      tts_base_url: "https://api.fish.audio",
    });
    expect(s.args.ttsKeySettings.get().apiKey).toBe("fish-key");
    expect(s.ttsSettings.get().enabled).toBe(true);
    expect(s.shown(".yui-voice-server__is-on")).toEqual([
      "Voice is on. The default voice is Shinobu.",
    ]);
    expect(s.shown(".yui-voice-server__brain")).toEqual([
      "She will speak once an agent or server is connected. Connection",
    ]);

    act(() => s.voice.querySelector<HTMLButtonElement>(".yui-voice-server__brain button")!.click());
    expect(s.qc.selectedTab()).toBe("connection");
  });

  it("drops the voice-is-on line once the server it turned on is reset, and a server set by hand gets its server line", async () => {
    const checkTtsServer = vi.fn(async (): Promise<ServerCheck | null> => ({ kind: "ok" }));
    const s = build(undefined, { checkTtsServer });
    act(() => {
      s.voice.querySelector<HTMLInputElement>("#yui-voice-step-key")!.value = "fish-key";
      s.voice.querySelector<HTMLButtonElement>(".yui-key-entry__action")!.click();
    });
    await settle();
    await settle();
    expect(s.shown(".yui-voice-server__is-on")).toHaveLength(1);

    act(() => s.voice.querySelector<HTMLButtonElement>('[data-svc-reset="tts"]')!.click());
    act(() => s.args.endpointsSettings.set({ tts_base_url: "http://127.0.0.1:8088" }));

    expect(s.shown(".yui-voice-server__is-on")).toEqual([]);
    expect(s.voice.querySelector(".yui-voice-server .yui-chat-status")).not.toBeNull();
  });

  it("a set voice server shows its name and connected state at rest, and opens its fields in place", () => {
    const s = build((args) =>
      args.endpointsSettings.set({ tts_provider: "fish", tts_base_url: "https://api.fish.audio" }),
    );
    const section = s.voice.querySelector<HTMLElement>(".yui-voice-server");
    expect(section).not.toBeNull();
    const hand = section!.querySelector<HTMLDetailsElement>("details")!;

    expect(section!.querySelector(".yui-row__label")?.textContent).toBe("Voice server");
    expect(section!.querySelector(".yui-disclosure-row__value")?.textContent).toBe("Fish Audio");
    expect(s.shown("#yui-voice-step-key")).toEqual([]);
    expect(hand.open).toBe(false);

    act(() => hand.querySelector<HTMLElement>("summary")!.click());

    expect(hand.open).toBe(true);
    expect(hand.querySelector("#yui-ep-tts_base_url")).not.toBeNull();
  });

  it.each([
    ["the panel's teardown", (qc: ReturnType<typeof build>["qc"]) => disposeNow(qc)],
    [
      "Escape",
      () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    ],
  ])("%s lands a typed TTS field and a typed TTS key", (_trigger, close) => {
    const s = build(undefined, { onCloseWindow: vi.fn() });
    const url = s.voice.querySelector<HTMLInputElement>("#yui-ep-tts_base_url");
    expect(url).not.toBeNull();

    fireEvent.input(url!, { target: { value: "http://127.0.0.1:8088" } });
    fireEvent.input(s.voice.querySelector<HTMLInputElement>("#yui-ttskey-input")!, {
      target: { value: "tts-key-5521" },
    });
    close(s.qc);

    expect(s.args.endpointsSettings.get().tts_base_url).toBe("http://127.0.0.1:8088");
    expect(s.args.ttsKeySettings.get().apiKey).toBe("tts-key-5521");
  });

  it("the server line under the set server shows Could not reach with Reconnect, and clicking it checks again", async () => {
    const checkTtsServer = vi.fn(
      async (): Promise<ServerCheck | null> => ({ kind: "unreachable" }),
    );
    const s = build((args) => args.endpointsSettings.set({ tts_base_url: "https://tts.test" }), {
      checkTtsServer,
    });
    await settle();
    await settle();

    const line = s.voice.querySelector<HTMLElement>(".yui-voice-server .yui-chat-status")!;
    expect(line.hidden).toBe(false);
    act(() => line.querySelector<HTMLButtonElement>(".yui-chat-status__action")!.click());
    await settle();
    await settle();

    expect(checkTtsServer).toHaveBeenCalledTimes(2);
  });

  it("a refused key's line offers Change key, which opens Set it by hand and focuses the TTS key", async () => {
    const checkTtsServer = vi.fn(async (): Promise<ServerCheck | null> => ({ kind: "refused" }));
    const s = build((args) => args.endpointsSettings.set({ tts_base_url: "https://tts.test" }), {
      checkTtsServer,
    });
    await settle();
    await settle();
    const hand = s.voice.querySelector<HTMLDetailsElement>(".yui-voice-server details")!;
    expect(hand.open).toBe(false);

    const action = s.voice.querySelector<HTMLButtonElement>(
      ".yui-voice-server .yui-chat-status__action",
    )!;
    expect(action.textContent).toBe("Change key");
    act(() => action.click());

    expect(hand.open).toBe(true);
    expect(document.activeElement?.id).toBe("yui-ttskey-input");
    expect(checkTtsServer).toHaveBeenCalledTimes(1);
  });

  it("offers the registered TTS providers above a model field", async () => {
    const s = build();
    const select = s.voice.querySelector<HTMLButtonElement>("#yui-svc-tts-provider")!;

    expect(select.disabled).toBe(false);
    expect(await optionNames(select)).toEqual([
      "Irodori",
      "OpenAI-compatible",
      "Fish Audio",
      "Qwen3-TTS",
      "Style-Bert-VITS2",
    ]);
    expect(s.voice.querySelector("#yui-ep-tts_model")).not.toBeNull();
  });

  it.each([
    ["Style-Bert-VITS2", "style-bert-vits2", "http://localhost:5000", "jvnv-F1-jp"],
    ["Qwen3-TTS", "qwen3-tts", "http://localhost:8091", "Qwen/Qwen3-TTS-12Hz-0.6B-Base"],
    ["Fish Audio", "fish", "https://api.fish.audio", "s2.1-pro-free"],
    ["OpenAI-compatible", "openai", "", "tts-1"],
  ])("selecting %s writes the provider, its URL and default model in one store write", async (name, provider, url, model) => {
    const s = build();
    const writes = vi.fn();
    s.args.endpointsSettings.subscribe(writes);

    await pickOption(s.voice.querySelector("#yui-svc-tts-provider")!, name);

    expect(writes).toHaveBeenCalledOnce();
    expect(s.args.endpointsSettings.get()).toMatchObject({
      tts_provider: provider,
      tts_base_url: url,
      tts_model: model,
    });
    expect(s.voice.querySelector<HTMLInputElement>("#yui-ep-tts_base_url")!.value).toBe(url);
    expect(s.voice.querySelector<HTMLInputElement>("#yui-ep-tts_model")!.value).toBe(model);
  });

  it("the provider select shows the override, else the bundled default", () => {
    const defaults = endpointDefaultsFromConfig({
      chat_base_url: "",
      stt_base_url: "",
      tts_base_url: "",
      tts_provider: "openai",
    });
    const s = build(undefined, { getEndpointDefaults: () => defaults });
    const select = s.voice.querySelector<HTMLElement>("#yui-svc-tts-provider")!;
    expect(select.textContent).toBe("OpenAI-compatible");

    act(() => s.args.endpointsSettings.set({ tts_provider: "irodori" }));
    expect(select.textContent).toBe("Irodori");
  });
});
