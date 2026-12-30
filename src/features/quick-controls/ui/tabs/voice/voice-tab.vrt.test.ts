// The Voice tab in WebKit at the 880x640 window's 507 px panel and 140 % text: no label is cut
// and nothing overflows in ko, en or ja.

import { act } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import fillerJson from "../../../../../../configs/filler.json";
import type { FillerConfig } from "../../../../../config/validators/filler";
import type { EndpointsConfig } from "../../../../../contract";
import { createTextSizeSettings } from "../../../../../settings/appearance/text-size-settings";
import { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { createPresetRegistry } from "../../../../../settings/preset/preset-registry";
import { createPushToTalkSettings } from "../../../../../settings/voice/push-to-talk-settings";
import { createReadingsSettings } from "../../../../../settings/voice/readings-settings";
import { createVadSettings } from "../../../../../settings/voice/vad-settings";
import { createVoiceInputStatus } from "../../../../../ui/chips/voice-input-status";
import { type Locale, setLocale } from "../../../../../ui/i18n";
import { createRefusedShortcut } from "../../../../push-to-talk/io/refused-shortcut";
import { createPushToTalkRow } from "../../../../push-to-talk/ui/shortcut-row";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs, makeSpeakerSelection, makeVoiceOutput } from "../../test-helpers";
import "../../../../../styles.css";
import "../../settings-window.css";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VOICES = {
  en: { id: "c2536221a1c141ceae2d11fe15503858", name: "Shinobu" },
  ja: { id: "d1a1a920956c40c0bac4ef6a92c92a20", name: "Tokai Teio" },
  ko: { id: "79a8364e57844ba5a463dbf3d29ce99c", name: "Sylvia" },
};
const noopLog = { debug() {}, info() {}, warn() {}, error() {} };
const REST_LABEL = { ko: "소리 내어 대답하기", en: "Speak replies aloud", ja: "声で返事する" };

let qc: ReturnType<typeof createQuickControls> | undefined;

beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  document.documentElement.style.removeProperty("--yui-text-scale");
  document.documentElement.removeAttribute("data-theme");
  document.body.innerHTML = '<div id="app"></div>';
});

afterEach(() => {
  act(() => qc?.dispose());
  qc = undefined;
  document.documentElement.style.removeProperty("--yui-text-scale");
  document.documentElement.removeAttribute("data-theme");
  localStorage.clear();
  document.body.innerHTML = "";
});

function mount(locale: Locale) {
  setLocale(locale);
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
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  const app = document.querySelector<HTMLElement>("#app")!;
  app.style.width = "507px";
  app.style.height = "640px";
  const args = defaultQcArgs(app);
  const endpointsSettings = createEndpointsSettings();
  endpointsSettings.set({
    tts_provider: "fish",
    tts_base_url: "https://api.fish.audio",
    tts_model: "s2.1-pro-free",
  });
  const getEndpoints = (): EndpointsConfig => ({
    chat_base_url: "http://127.0.0.1:11434/v1",
    stt_base_url: "http://stt.test/v1",
    tts_base_url: endpointsSettings.get().tts_base_url,
    tts_provider: endpointsSettings.get().tts_provider as EndpointsConfig["tts_provider"],
  });
  const sttServerSettings = args.sttServerSettings;
  const textSizeSettings = createTextSizeSettings();
  textSizeSettings.setScale(1.4);
  const pushToTalkSettings = createPushToTalkSettings({
    storage: { load: () => ({ accelerator: "Ctrl+Space" }), save: () => {} },
  });
  qc = createQuickControls({
    ...args,
    endpointsSettings,
    sttServerSettings,
    speakerSelection: makeSpeakerSelection(["natsume", "ayase"]),
    voiceOutput: makeVoiceOutput(),
    getDefaultVoices: () => VOICES,
    getFillerConfig: () => fillerJson as FillerConfig,
    getEndpoints,
    pushToTalkRow: createPushToTalkRow({
      store: pushToTalkSettings,
      getEffective: () => pushToTalkSettings.get() ?? "",
      refused: createRefusedShortcut(),
      getEndpoints,
      subscribeSttServer: sttServerSettings.subscribe,
      os: "macos",
      log: noopLog,
    }),
    readingsSettings: createReadingsSettings({
      storage: { load: () => ({ text: "a=b\nc=d" }), save: () => {} },
    }),
    vad: createVadSettings({
      storage: { load: () => ({ silenceMs: 1500, bargeIn: true }), save: () => {} },
    }),
    voiceStatus: createVoiceInputStatus(),
    presetRegistry: createPresetRegistry(),
    textSizeSettings,
  });
  qc.open({ page: "voice" });
  return qc;
}

function cutLabels(root: HTMLElement): string[] {
  const selectors = [
    ".yui-tabs__label",
    ".yui-tabpanel__title",
    ".yui-tabgroup__title",
    ".yui-tabgroup__scope",
    ".yui-row__label",
    ".yui-disclosure-row__value",
    ".yui-push-to-talk__trigger",
    ".yui-filler-kind__select",
  ];
  return [...root.querySelectorAll<HTMLElement>(selectors.join(","))]
    .filter((el) => !el.closest("[hidden]") && el.getClientRects().length > 0)
    .filter((el) => el.scrollWidth > el.clientWidth + 0.5)
    .map((el) => `${el.className}: ${el.textContent}`);
}

function overflowing(root: HTMLElement): string[] {
  const panel = root.querySelector<HTMLElement>("#yui-panel-voice")!;
  const boxes = [
    root,
    root.querySelector<HTMLElement>(".yui-quick__body"),
    panel,
    ...panel.querySelectorAll<HTMLElement>(
      ".yui-tabgroup, .yui-group, .yui-disclosure-row, .yui-row, .yui-svc, .yui-filler__lang-note, .yui-filler-kind",
    ),
  ].filter((el): el is HTMLElement => el !== null && el.getClientRects().length > 0);
  return boxes
    .filter((el) => el.scrollWidth > el.clientWidth + 1)
    .map((el) => `${el.className}: ${el.scrollWidth} > ${el.clientWidth}`);
}

it.each([
  "ko",
  "en",
  "ja",
] as const)("keeps every label whole and inside the 507 px panel at 140 %% in %s", async (locale) => {
  await page.viewport(880, 640);
  const mounted = mount(locale);
  await document.fonts.ready;

  expect(mounted.el.textContent).toContain(REST_LABEL[locale]);
  expect(cutLabels(mounted.el)).toEqual([]);
  expect(overflowing(mounted.el)).toEqual([]);

  // Open the main voice row, the filler row and Advanced: their rows and fields keep their labels.
  for (const summary of mounted.el.querySelectorAll<HTMLElement>(
    "#yui-panel-voice .yui-disclosure-row > details > summary.yui-disclosure-row__head, #yui-panel-voice details.yui-tabadvanced__fold > summary",
  )) {
    act(() => {
      summary.click();
    });
  }
  const fillerDetails = mounted.el.querySelector<HTMLDetailsElement>(".yui-filler > details")!;
  expect(fillerDetails.open).toBe(true);
  // Open one filler kind row too so the phrase textarea and its controls are covered.
  act(() => {
    mounted.el.querySelector<HTMLButtonElement>(".yui-filler-kind__toggle")!.click();
  });
  expect(cutLabels(mounted.el)).toEqual([]);
  expect(overflowing(mounted.el)).toEqual([]);
});
