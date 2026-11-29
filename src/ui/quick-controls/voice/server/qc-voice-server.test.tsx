// @vitest-environment jsdom
/**
 * qc-voice-server.test.tsx — the Voice page's Voice server section in the panel: turning voice on
 * before any chat server, the set state, and the TTS drafts the panel's teardown lands.
 */

import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../../contract";
import { createFlagSettings } from "../../../../settings/persisted-store";
import { setLocale } from "../../../i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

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

  function build(set?: (args: ReturnType<typeof defaultQcArgs>) => void) {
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

    act(() => {
      input!.value = "fish-key";
      s.voice.querySelector<HTMLButtonElement>(".yui-start__voice-turn")!.click();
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
    expect(s.shown(".yui-start__voice-is-on")).toEqual([
      "Voice is on. The default voice is Shinobu.",
    ]);
    expect(s.shown(".yui-voice-server__brain")).toEqual([
      "She will speak once her brain is connected. Connection",
    ]);

    act(() => s.voice.querySelector<HTMLButtonElement>(".yui-voice-server__brain button")!.click());
    expect(s.qc.selectedTab()).toBe("conn");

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
});
