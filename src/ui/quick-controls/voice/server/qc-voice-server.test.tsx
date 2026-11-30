// @vitest-environment jsdom
/**
 * qc-voice-server.test.tsx — the Voice page's Voice server section in the panel: turning voice on
 * before any chat server, the set state and its server line, the TTS provider select, and the TTS
 * drafts the panel's teardown lands.
 */

import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../../contract";
import type { ServerCheck } from "../../../../io/chat/models/server-check";
import { endpointDefaultsFromConfig } from "../../../../settings/backend/endpoints-settings";
import { createFlagSettings } from "../../../../settings/persisted-store";
import { setLocale } from "../../../i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs, optionNames, pickOption } from "../../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VOICES = {
  en: { id: "c2536221a1c141ceae2d11fe15503858", name: "Shinobu" },
  ja: { id: "d1a1a920956c40c0bac4ef6a92c92a20", name: "Tokai Teio" },
  ko: { id: "79a8364e57844ba5a463dbf3d29ce99c", name: "Sylvia" },
};

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

describe("createQuickControls — the Voice server section", () => {
  let mount: HTMLElement;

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
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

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
      ttsSettings,
      getDefaultVoices: () => VOICES,
      getEndpoints,
      getFetch: async () => async () => new Response('{"items":[]}', { status: 200 }),
      ...extra,
    });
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
    const input = s.voice.querySelector<HTMLInputElement>(".yui-voice-server #yui-start-voice-key");
    expect(input).not.toBeNull();
    expect(input!.closest("[hidden]")).toBeNull();

    act(() => {
      input!.value = "fish-key";
      s.voice.querySelector<HTMLButtonElement>(".yui-voice-step__turn")!.click();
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
      "She will speak once her brain is connected. Connection",
    ]);

    act(() => s.voice.querySelector<HTMLButtonElement>(".yui-voice-server__brain button")!.click());
    expect(s.qc.selectedTab()).toBe("conn");

    s.qc.dispose();
  });

  it("drops the voice-is-on line once the server it turned on is reset, and a server set by hand gets its server line", async () => {
    const checkTtsServer = vi.fn(async (): Promise<ServerCheck | null> => ({ kind: "ok" }));
    const s = build(undefined, { checkTtsServer });
    act(() => {
      s.voice.querySelector<HTMLInputElement>("#yui-start-voice-key")!.value = "fish-key";
      s.voice.querySelector<HTMLButtonElement>(".yui-voice-step__turn")!.click();
    });
    await settle();
    await settle();
    expect(s.shown(".yui-voice-server__is-on")).toHaveLength(1);

    act(() => s.voice.querySelector<HTMLButtonElement>('[data-svc-reset="tts"]')!.click());
    act(() => s.args.endpointsSettings.set({ tts_base_url: "http://127.0.0.1:8088" }));

    expect(s.shown(".yui-voice-server__is-on")).toEqual([]);
    expect(s.voice.querySelector(".yui-voice-server .yui-chat-status")).not.toBeNull();
    s.qc.dispose();
  });

  it("a set voice server shows its name with Change, which opens Set it by hand", () => {
    const s = build((args) =>
      args.endpointsSettings.set({ tts_provider: "fish", tts_base_url: "https://api.fish.audio" }),
    );
    const section = s.voice.querySelector<HTMLElement>(".yui-voice-server");
    expect(section).not.toBeNull();
    const hand = section!.querySelector<HTMLDetailsElement>("details")!;

    expect(s.shown(".yui-voice-server .yui-row__label")).toEqual(["Fish Audio"]);
    expect(s.shown(".yui-voice-server #yui-start-voice-key")).toEqual([]);
    expect(hand.open).toBe(false);

    act(() => section!.querySelector<HTMLButtonElement>(".yui-voice-server__change")!.click());

    expect(hand.open).toBe(true);
    expect(hand.querySelector("#yui-ep-tts_base_url")).not.toBeNull();

    s.qc.dispose();
  });

  it("the panel's teardown lands a typed TTS field and a typed TTS key", () => {
    const s = build();
    const url = s.voice.querySelector<HTMLInputElement>("#yui-ep-tts_base_url");
    expect(url).not.toBeNull();

    fireEvent.input(url!, { target: { value: "http://127.0.0.1:8088" } });
    fireEvent.input(s.voice.querySelector<HTMLInputElement>("#yui-ttskey-input")!, {
      target: { value: "tts-key-5521" },
    });
    act(() => s.qc.dispose());

    expect(s.args.endpointsSettings.get().tts_base_url).toBe("http://127.0.0.1:8088");
    expect(s.args.ttsKeySettings.get().apiKey).toBe("tts-key-5521");
  });

  it("Escape lands a typed TTS field and a typed TTS key before the window closes", () => {
    const closeWindow = vi.fn();
    const s = build(undefined, { onCloseWindow: closeWindow });
    fireEvent.input(s.voice.querySelector<HTMLInputElement>("#yui-ep-tts_base_url")!, {
      target: { value: "http://127.0.0.1:8088" },
    });
    fireEvent.input(s.voice.querySelector<HTMLInputElement>("#yui-ttskey-input")!, {
      target: { value: "tts-key-5521" },
    });

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    expect(s.args.endpointsSettings.get().tts_base_url).toBe("http://127.0.0.1:8088");
    expect(s.args.ttsKeySettings.get().apiKey).toBe("tts-key-5521");
    expect(closeWindow).toHaveBeenCalledOnce();
    s.qc.dispose();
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
    s.qc.dispose();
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
    s.qc.dispose();
  });

  it("offers Irodori, OpenAI and Fish as TTS providers above a model field", async () => {
    const s = build();
    const select = s.voice.querySelector<HTMLButtonElement>("#yui-svc-tts-provider")!;

    expect(select.disabled).toBe(false);
    expect(await optionNames(select)).toEqual(["Irodori", "OpenAI", "Fish Audio"]);
    expect(s.voice.querySelector("#yui-ep-tts_model")).not.toBeNull();
    s.qc.dispose();
  });

  it.each([
    ["Fish Audio", "fish", "https://api.fish.audio", "s2.1-pro-free"],
    ["OpenAI", "openai", "https://api.openai.com", "gpt-4o-mini-tts"],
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
    s.qc.dispose();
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
    expect(select.textContent).toBe("OpenAI");

    act(() => s.args.endpointsSettings.set({ tts_provider: "irodori" }));
    expect(select.textContent).toBe("Irodori");
    s.qc.dispose();
  });
});
