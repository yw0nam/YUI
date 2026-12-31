// The General tab measured in WebKit in the narrowest settings window (880x640, a 507px panel) at
// 140 % text: no label is cut and nothing runs past the panel, in en, ko and ja.

import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../../../styles.css";
import "../../settings-window.css";
import { createChatHistoryStore } from "../../../../../io/chat/conversation/chat-history-store";
import { createSessionDiagnosticsStore } from "../../../../../io/chat/conversation/session-diagnostics";
import { createTextSizeSettings } from "../../../../../settings/appearance/text-size-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";
import { cutInView } from "../rest-test-helpers";

let qc: ReturnType<typeof createQuickControls> | undefined;

beforeEach(async () => {
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  await page.viewport(507, 640);
});

afterEach(() => {
  qc?.dispose();
  qc = undefined;
  document.documentElement.style.removeProperty("--yui-text-scale");
  setLocale("en");
  localStorage.clear();
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("cuts nothing on General in %s, at rest and with every row open", async (locale) => {
  setLocale(locale);
  const textSizeSettings = createTextSizeSettings();
  textSizeSettings.setScale(1.4);
  const transcript = createChatHistoryStore();
  transcript.append({ role: "user", text: "Morning", ts: Date.now() });
  qc = createQuickControls({
    ...defaultQcArgs(document.querySelector<HTMLElement>("#app")!),
    textSizeSettings,
    transcript,
    sessionDiagnostics: createSessionDiagnosticsStore(),
    onGuide: () => {},
    onReplayFirstConversation: () => {},
    onOpenDevtools: () => {},
  });
  qc.open({ page: "general" });
  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-general")!;
  await document.fonts.ready;
  expect(cutInView(panel)).toEqual([]);

  for (const row of panel.querySelectorAll("details")) row.open = true;

  expect(cutInView(panel)).toEqual([]);
  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
});
