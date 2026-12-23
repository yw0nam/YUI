// The Connection tab measured in WebKit in the narrowest settings window (880x640, a 507px panel) at
// 140 % text: no label is cut and nothing runs past the panel, in en, ko and ja.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import "../../../../../styles.css";
import "../../settings-window.css";
import { createTextSizeSettings } from "../../../../../settings/appearance/text-size-settings";
import { createScreenshotSettings } from "../../../../../settings/capture/screenshot-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs, fakePlugins, fakeWebSocketPort } from "../../test-helpers";
import { cutInView } from "../rest-test-helpers";

const HM_URL = "http://127.0.0.1:8646";
let qc: ReturnType<typeof createQuickControls> | undefined;

beforeEach(async () => {
  vi.stubGlobal("__APP_VERSION__", "9.9.9");
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  await page.viewport(507, 640);
});

afterEach(() => {
  vi.unstubAllGlobals();
  qc?.dispose();
  qc = undefined;
  document.documentElement.style.removeProperty("--yui-text-scale");
  setLocale("en");
  localStorage.clear();
});

function mount(server?: { chat_base_url: string; chat_api: string; chat_model?: string }) {
  const args = defaultQcArgs(document.querySelector<HTMLElement>("#app")!);
  if (server) args.endpointsSettings.set(server);
  const textSizeSettings = createTextSizeSettings();
  textSizeSettings.setScale(1.4);
  const settings = createScreenshotSettings({ storage: { load: () => null, save: () => {} } });
  settings.setEnabled(true);
  const { host, manage } = fakePlugins({
    revision: 1,
    plugins: [
      {
        id: "weather-notes",
        version: "0.1.0",
        description: "Weather for the day.",
        source: "community",
        path: "/plugins/weather-notes",
        enabled: true,
        consented: true,
        error: null,
        servers: [],
        tools: [],
        skills: [],
        hidden: [],
      },
    ],
  });
  qc = createQuickControls({
    ...args,
    settings,
    textSizeSettings,
    plugins: { host, manage },
    webSocketClient: fakeWebSocketPort({ kind: "ready", chat_id: "yui-1", base_url: HM_URL }),
  });
  qc.open({ page: "connection" });
  return qc.el.querySelector<HTMLElement>("#yui-panel-connection")!;
}

describe.each([
  "en",
  "ko",
  "ja",
] as const)("the Connection tab in %s at 507 px and large text", (locale) => {
  beforeEach(() => setLocale(locale));

  it("cuts nothing with every row open while connected", async () => {
    const panel = mount({ chat_base_url: HM_URL, chat_api: "websocket" });
    await document.fonts.ready;
    expect(cutInView(panel)).toEqual([]);

    for (const row of panel.querySelectorAll("details")) row.open = true;

    expect(cutInView(panel)).toEqual([]);
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  });

  it("cuts nothing on the first run, on each of the three choices", async () => {
    const panel = mount();
    await document.fonts.ready;
    for (const choice of [0, 1, 2]) {
      panel.querySelectorAll<HTMLElement>(".yui-setup__choice [role=radio]")[choice]!.click();
      await expect.poll(() => panel.querySelectorAll("input[id^=yui-]").length).toBeGreaterThan(0);
      expect(cutInView(panel)).toEqual([]);
    }
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  });
});
