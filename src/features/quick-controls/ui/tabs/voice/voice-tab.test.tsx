// @vitest-environment jsdom
// The Voice tab through the panel: its rows at rest, what each kind of row opens, changed values,
// the error states, and a focus link into a closed row.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../../../contract";
import type { ServerCheck } from "../../../../../io/http/server-check";
import { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import {
  createPresetRegistry,
  type PresetRegistry,
} from "../../../../../settings/preset/preset-registry";
import { createRestSettings } from "../../../../../settings/rest/rest-settings";
import { createPushToTalkSettings } from "../../../../../settings/voice/push-to-talk-settings";
import { createReadingsSettings } from "../../../../../settings/voice/readings-settings";
import { createVadSettings } from "../../../../../settings/voice/vad-settings";
import { createVoiceInputStatus } from "../../../../../ui/chips/voice-input-status";
import { setLocale, t } from "../../../../../ui/i18n";
import { createRefusedShortcut } from "../../../../push-to-talk/io/refused-shortcut";
import { createPushToTalkRow } from "../../../../push-to-talk/ui/shortcut-row";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs, makeSpeakerSelection, makeVoiceOutput } from "../../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VOICES = {
  en: { id: "c2536221a1c141ceae2d11fe15503858", name: "Shinobu" },
  ja: { id: "d1a1a920956c40c0bac4ef6a92c92a20", name: "Tokai Teio" },
  ko: { id: "79a8364e57844ba5a463dbf3d29ce99c", name: "Sylvia" },
};

const noopLog = { debug() {}, info() {}, warn() {}, error() {} };

function seedPresets() {
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({
      active: "aaaa0001",
      list: [
        { id: "default", name: "default" },
        { id: "aaaa0001", name: "natsume" },
      ],
    }),
  );
}

interface BuildOpts {
  fish?: boolean;
  sttUrl?: string;
  pttShortcut?: string;
  checkTtsServer?: () => Promise<ServerCheck | null>;
  checkSttServer?: () => Promise<ServerCheck | null>;
  presetRegistry?: PresetRegistry;
  canManageVoices?: () => boolean;
}

function build({
  fish = true,
  sttUrl = "http://stt.test/v1",
  pttShortcut = "Ctrl+Space",
  checkTtsServer,
  checkSttServer,
  presetRegistry,
  canManageVoices = () => true,
}: BuildOpts = {}) {
  const mount = document.body.appendChild(document.createElement("div"));
  const args = defaultQcArgs(mount);
  const endpointsSettings = createEndpointsSettings();
  if (fish) {
    endpointsSettings.set({
      tts_provider: "fish",
      tts_base_url: "https://api.fish.audio",
      tts_model: "s2.1-pro-free",
    });
  }
  const getEndpoints = (): EndpointsConfig => ({
    chat_base_url: "http://127.0.0.1:11434/v1",
    stt_base_url: sttUrl,
    tts_base_url: endpointsSettings.get().tts_base_url,
    tts_provider: endpointsSettings.get().tts_provider as EndpointsConfig["tts_provider"],
  });
  const speakerSelection = makeSpeakerSelection(["natsume", "ayase"]);
  const fillerSettings = args.fillerSettings;
  const sttServerSettings = args.sttServerSettings;
  const pushToTalkSettings = createPushToTalkSettings({
    storage: {
      load: () => (pttShortcut === "" ? null : { accelerator: pttShortcut }),
      save: () => {},
    },
  });
  const sttKeySettings = args.sttKeySettings;
  const pushToTalkRow = createPushToTalkRow({
    store: pushToTalkSettings,
    getEffective: () => pushToTalkSettings.get() ?? "",
    refused: createRefusedShortcut(),
    getEndpoints,
    subscribeSttServer: sttServerSettings.subscribe,
    os: "macos",
    log: noopLog,
  });
  const readingsSettings = createReadingsSettings({
    storage: { load: () => ({ text: "a=b\nc=d" }), save: () => {} },
  });
  const vad = createVadSettings({
    storage: { load: () => ({ silenceMs: 1500, bargeIn: true }), save: () => {} },
  });
  const voiceStatus = createVoiceInputStatus();
  const ttsSettings = createFlagSettings(true);
  const restSettings = createRestSettings();
  const qc = createQuickControls({
    ...args,
    endpointsSettings,
    speakerSelection,
    fillerSettings,
    sttServerSettings,
    sttKeySettings,
    pushToTalkRow,
    readingsSettings,
    vad,
    voiceStatus,
    ttsSettings,
    voiceOutput: makeVoiceOutput(ttsSettings, restSettings),
    getDefaultVoices: () => VOICES,
    getEndpoints,
    checkTtsServer,
    checkSttServer,
    canManageVoices,
    presetRegistry,
  });
  qc.open({ page: "voice" });
  const voice = qc.el.querySelector<HTMLElement>("#yui-panel-voice")!;
  return {
    qc,
    voice,
    args,
    endpointsSettings,
    speakerSelection,
    fillerSettings,
    readingsSettings,
    vad,
    voiceStatus,
    restSettings,
  };
}

/** The main rows' names and values in order, the groups' headings and scope lines, and the Advanced summary. */
function atRest(voice: HTMLElement) {
  const main = [...voice.querySelectorAll<HTMLElement>(".yui-tabgroup")].filter(
    (group) => !group.closest(".yui-tabadvanced__fold"),
  );
  return {
    groups: main.map((group) => ({
      title: group.querySelector(".yui-tabgroup__title")?.textContent,
      scope: group.querySelector(".yui-tabgroup__scope")?.textContent ?? null,
      rows: [...group.querySelectorAll<HTMLElement>(".yui-group > *")]
        .filter((row) => !row.hidden)
        .map((row) => {
          const label = row.querySelector(".yui-row__label")?.textContent;
          const sw = row.querySelector<HTMLElement>('[role="switch"]');
          if (sw) return [label, sw.getAttribute("aria-checked") === "true" ? "on" : "off"];
          const value =
            row.querySelector(".yui-disclosure-row__value")?.textContent ??
            row.querySelector(".yui-push-to-talk__trigger")?.textContent;
          return [label, value];
        }),
    })),
    advanced: voice.querySelector(".yui-tabadvanced__fold > summary")?.textContent?.trim(),
  };
}

function openRow(voice: HTMLElement, label: string): HTMLDetailsElement {
  const row = [...voice.querySelectorAll<HTMLElement>(".yui-disclosure-row")].find(
    (el) => el.querySelector(".yui-disclosure-row__head .yui-row__label")?.textContent === label,
  );
  expect(row, `row ${label}`).toBeTruthy();
  const details = row!.querySelector("details")!;
  act(() => {
    fireEvent.click(row!.querySelector("summary")!);
  });
  return details;
}

let cleanups: Array<() => void> = [];

beforeEach(() => {
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);
    return 1;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
  localStorage.clear();
  seedPresets();
  setLocale("en");
  cleanups = [];
});

afterEach(() => {
  act(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function mount(opts: BuildOpts = {}) {
  const built = build(opts);
  cleanups.push(() => built.qc.dispose());
  return built;
}

describe("the Voice tab at rest", () => {
  it("shows its rows, group scopes and Advanced count as one list", () => {
    const { voice } = mount({ presetRegistry: createPresetRegistry() });

    expect(atRest(voice)).toEqual({
      groups: [
        {
          title: "natsume's voice",
          scope: null,
          rows: [
            ["Speak replies aloud", "on"],
            ["Voice", "Natsume"],
            ["Fillers while thinking", "on"],
          ],
        },
        {
          title: "When I speak",
          scope: "Applies to every character",
          rows: [
            ["Listen on the mic", "off"],
            ["Push to talk", "⌃Space"],
          ],
        },
      ],
      advanced: "Advanced · 8",
    });
  });

  it("shows no voice server on the voice row when none is set, and offers the Fish key step and caution when opened", () => {
    const { voice } = mount({ fish: false });

    expect(atRest(voice).groups[0]?.rows[1]).toEqual(["Voice", "No server"]);
    openRow(voice, "Voice");

    const caution = voice.querySelector<HTMLDetailsElement>(".yui-caution-row")!;
    expect(caution.querySelector(".yui-caution-row__title")?.textContent).toBe(
      "Sent text may be used to train Fish Audio",
    );
    expect(caution.querySelector(".yui-caution-row__body")?.textContent).toBe(
      "Free access can end.",
    );
    expect(voice.querySelector("#yui-voice-step-key")).not.toBeNull();
    expect(voice.querySelector(".yui-key-entry__action")?.textContent).toBe("Turn on voice");
  });
});

describe("what each kind of row opens or flips", () => {
  it("flips a switch row without opening anything and keeps its store", () => {
    const { voice, fillerSettings, voiceStatus } = mount();
    expect(voice.querySelectorAll(".yui-filler.yui-disclosure-row")).toHaveLength(1);

    const mic = voice.querySelector<HTMLButtonElement>(".yui-voice-switch")!;
    act(() => mic.click());
    expect(voiceStatus.get().state).toBe("listening");
    expect(mic.getAttribute("aria-checked")).toBe("true");

    const filler = voice.querySelector<HTMLButtonElement>(".yui-filler-switch")!;
    act(() => filler.click());
    expect(fillerSettings.get().enabled).toBe(false);
    expect(filler.closest("details")).toBeNull();
  });

  it("opens the voice row to its speaker list, preview and add", () => {
    const { voice } = mount();

    const details = openRow(voice, "Voice");
    expect(details.open).toBe(true);
    expect(details.querySelectorAll(".yui-spks .yui-spk[role=radio]")).toHaveLength(2);
    expect(details.querySelector(".yui-spk__preview")).not.toBeNull();
    expect(details.querySelector(".yui-spk--add")).not.toBeNull();
  });

  it("opens the filler row to its language segment and fourteen phrase pools", () => {
    const { voice } = mount();

    const details = openRow(voice, "Fillers while thinking");
    expect(details.querySelector(".yui-filler-lang-seg .yui-seg__btn")).not.toBeNull();
    expect(details.querySelectorAll("textarea")).toHaveLength(14);
    expect(details.querySelector("textarea")?.getAttribute("placeholder")).toBe(
      "Blank uses the default phrases",
    );
  });

  it("opens the caution row on a click for what Fish Audio may do with sent text", () => {
    const { voice } = mount({ fish: false });
    openRow(voice, "Voice");
    const caution = voice.querySelector<HTMLDetailsElement>(".yui-caution-row")!;
    expect(caution.open).toBe(false);

    act(() => {
      fireEvent.click(caution.querySelector("summary")!);
    });
    expect(caution.open).toBe(true);
  });

  it("opens Advanced to the server rows, tuning rows and listening rows", () => {
    const { voice } = mount({ presetRegistry: createPresetRegistry() });
    const advanced = voice.querySelector<HTMLDetailsElement>("details.yui-tabadvanced__fold")!;
    expect(advanced.open).toBe(false);

    act(() => {
      fireEvent.click(advanced.querySelector("summary")!);
    });
    expect(advanced.open).toBe(true);
    expect(
      [...advanced.querySelectorAll(".yui-tabgroup__title")].map((el) => el.textContent),
    ).toEqual(["Speaking server", "Fish Audio tuning", "Listening server"]);
    expect(
      advanced.querySelectorAll(".yui-tabgroup")[2]?.querySelector(".yui-tabgroup__scope")
        ?.textContent,
    ).toBe("Applies to every character");
    expect(
      advanced.querySelector(".yui-voice-server .yui-disclosure-row__value")?.textContent,
    ).toBe("Fish Audio");
    expect([...advanced.querySelectorAll(".yui-gain__label")].map((el) => el.textContent)).toEqual([
      "Speed",
      "Variation",
      "Top P",
    ]);
    expect(advanced.querySelector(".yui-stt-row .yui-disclosure-row__value")?.textContent).toBe(
      "stt.test",
    );
    expect(advanced.querySelector(".yui-silence-row .yui-disclosure-row__value")?.textContent).toBe(
      "1.5 s",
    );
    expect(advanced.querySelector(".yui-reading .yui-disclosure-row__value")?.textContent).toBe(
      "2 entries",
    );
  });
});

describe("her voice held off by a Focus", () => {
  it("shows the switch off with its line, and a press turns her voice on and drops the line", () => {
    const { voice, restSettings } = mount();
    const row = () => {
      const button = voice.querySelector<HTMLButtonElement>(".yui-tts-switch");
      return {
        checked: button?.getAttribute("aria-checked"),
        line: button?.closest(".yui-row")?.querySelector(".yui-row__sub")?.textContent ?? null,
      };
    };
    act(() => {
      restSettings.start("focus_25");
      restSettings.setVoiceOff(true);
    });
    expect(row()).toEqual({ checked: "false", line: "Off until this Focus ends" });

    act(() => voice.querySelector<HTMLButtonElement>(".yui-tts-switch")!.click());
    expect(row()).toEqual({ checked: "true", line: null });
  });
});

describe("a changed value shows on the closed row", () => {
  it("updates the voice row with the active voice, the reading count and the silence wait", () => {
    const { voice, speakerSelection, readingsSettings, vad } = mount();

    act(() => speakerSelection.select("ayase"));
    const voiceValue = () =>
      voice.querySelector(".yui-voice-main .yui-disclosure-row__value")?.textContent;
    expect(voiceValue()).toBe("Ayase");

    act(() => readingsSettings.setText("a=b\nc=d\ne=f"));
    expect(voice.querySelector(".yui-reading .yui-disclosure-row__value")?.textContent).toBe(
      "3 entries",
    );

    act(() => vad.setSilenceMs(2000));
    expect(voice.querySelector(".yui-silence-row .yui-disclosure-row__value")?.textContent).toBe(
      "2 s",
    );

    act(() => speakerSelection.select("natsume"));
    expect(voiceValue()).toBe("Natsume");
  });

  it("updates the voice server row when the provider changes", () => {
    const { voice, endpointsSettings } = mount();
    act(() =>
      endpointsSettings.set({
        tts_provider: "openai",
        tts_base_url: "https://api.openai.com",
      }),
    );
    expect(voice.querySelector(".yui-voice-server .yui-disclosure-row__value")?.textContent).toBe(
      "OpenAI",
    );
  });
});

describe("state rows", () => {
  it("shows a refused TTS server with Change key, which opens the closed row and focuses its key", async () => {
    const checkTtsServer = vi.fn(async (): Promise<ServerCheck | null> => ({ kind: "refused" }));
    const { voice } = mount({ checkTtsServer });
    expect(voice.querySelector(".yui-voice-server")?.classList.contains("yui-disclosure-row")).toBe(
      true,
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const status = voice.querySelector<HTMLElement>(".yui-voice-server .yui-chat-status")!;
    expect(status.hidden).toBe(false);
    expect(status.textContent).toContain(t("svc.chat_models_refused"));
    const action = status.querySelector<HTMLButtonElement>(".yui-chat-status__action")!;
    expect(action.textContent).toBe("Change key");
    const details = voice.querySelector<HTMLDetailsElement>(".yui-voice-server details")!;
    expect(details.open).toBe(false);

    act(() => action.click());
    expect(details.open).toBe(true);
    expect(document.activeElement?.id).toBe("yui-ttskey-input");
  });

  it("offers the STT server link on Push to talk when no STT server is set, and it opens the closed row", () => {
    const { voice } = mount({ sttUrl: "", pttShortcut: "Ctrl+Space" });
    const link = [
      ...voice.querySelectorAll<HTMLButtonElement>(".yui-push-to-talk__footer button"),
    ].find((button) => button.textContent === "Go to STT server URL")!;
    expect(link).toBeTruthy();
    const stt = voice.querySelector<HTMLDetailsElement>(".yui-stt-row details");
    expect(stt).not.toBeNull();
    const advanced = voice.querySelector<HTMLDetailsElement>("details.yui-tabadvanced__fold");
    expect(advanced).not.toBeNull();
    expect(stt!.open).toBe(false);
    expect(advanced!.open).toBe(false);

    act(() => link.click());
    expect(advanced!.open).toBe(true);
    expect(stt!.open).toBe(true);
    expect(document.activeElement?.id).toBe("yui-ep-stt_base_url");
  });
});

describe("Advanced rows open in place", () => {
  it("opens the voice server, tuning, STT, silence and reading rows", () => {
    const { voice } = mount();
    const advanced = voice.querySelector<HTMLDetailsElement>("details.yui-tabadvanced__fold")!;
    act(() => {
      fireEvent.click(advanced.querySelector("summary")!);
    });

    const server = openRow(voice, "Voice server");
    expect(server.open).toBe(true);
    expect(server.querySelector("#yui-ep-tts_base_url")?.getAttribute("placeholder")).toBe(
      "Default",
    );
    expect(server.querySelector("#yui-ttskey-input")?.getAttribute("placeholder")).toBe(
      "Use default key",
    );

    const stt = openRow(voice, "Speech recognition server");
    expect(stt.querySelector("#yui-ep-stt_base_url")?.getAttribute("placeholder")).toBe("Default");
    expect(stt.querySelector("#yui-ep-stt_language")?.getAttribute("placeholder")).toBe("Auto");
    expect(stt.querySelector("#yui-sttkey-input")).not.toBeNull();

    const silence = openRow(voice, "Silence that ends your turn");
    expect(silence.querySelector(".yui-vad__slider input")).not.toBeNull();

    const reading = openRow(voice, "Pronunciation list");
    expect(reading.querySelector("textarea")?.getAttribute("placeholder")).toBe("API=ay-pee-eye");
    expect(advanced.open).toBe(true);
  });

  it("keeps the barge-in switch in Advanced and turns it", () => {
    const { voice, vad } = mount();
    const barge = voice.querySelector<HTMLButtonElement>(".yui-bargein-switch")!;
    expect(barge.closest(".yui-tabadvanced__fold")).not.toBeNull();
    act(() => barge.click());
    expect(vad.get().bargeIn).toBe(false);
    expect(barge.getAttribute("aria-checked")).toBe("false");
  });
});
