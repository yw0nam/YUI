// @vitest-environment jsdom
/**
 * chat-type.test.tsx — the chat type row tells the two types apart: the popup carries the long
 * names, and the closed trigger shows the short name.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAgentSettings } from "../../../../../settings/backend/agent-settings";
import { createChatKeySettings } from "../../../../../settings/backend/api-key-settings";
import { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { type Locale, setLocale, t } from "../../../../../ui/i18n";
import { CARD_GUIDE_URL } from "../../constants";
import {
  inMemoryAgentStorage,
  optionNames,
  pickOption,
  renderConnection,
} from "../../test-helpers";
import { createConnectionSection } from "../connection-section";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORDER = ["chat_completions", "websocket"] as const;
const LONG = {
  en: {
    chat_completions: "Chat Completions · YUI sends the history",
    websocket: "WebSocket · persistent connection",
  },
  ko: {
    chat_completions: "Chat Completions · 기록을 YUI가 보냄",
    websocket: "WebSocket · 연결 유지",
  },
} as const;
const SHORT = { chat_completions: "Chat Completions", websocket: "WebSocket" };

describe("chat type row", () => {
  let endpointsSettings: ReturnType<typeof createEndpointsSettings>;

  beforeEach(() => {
    globalThis.localStorage?.clear();
    endpointsSettings = createEndpointsSettings();
  });
  // Each page the case built, disposed after it.
  const open: { unmount(): void }[] = [];
  afterEach(() => {
    for (const tab of open.splice(0)) tab.unmount();
    document.body.innerHTML = "";
  });

  function build(locale: Locale) {
    setLocale(locale);
    const chatKeySettings = createChatKeySettings();
    const tab = renderConnection(
      createConnectionSection({
        endpointsSettings,
        chatKeySettings,
        agentSettings: createAgentSettings({ storage: inMemoryAgentStorage() }),
        log: { debug() {}, info() {}, warn() {}, error() {} },
        onConnected: () => {},
      }),
    );
    tab.refresh();
    open.push(tab);
    return tab;
  }

  const q = (el: HTMLElement, sel: string) => el.querySelector<HTMLElement>(sel)!;

  for (const locale of ["en", "ko"] as const) {
    it(`${locale}: the open list carries the long names in the agreed order`, async () => {
      const tab = build(locale);
      expect(await optionNames(q(tab.el, ".yui-chat-type"))).toEqual(
        ORDER.map((a) => LONG[locale][a]),
      );
    });
  }

  it("the closed trigger follows the selection", async () => {
    const tab = build("en");
    const select = q(tab.el, ".yui-chat-type");
    for (const api of ORDER) {
      if (select.textContent !== SHORT[api]) await pickOption(select, LONG.en[api]);
      expect(select.textContent).toBe(SHORT[api]);
    }
  });

  it("the select keeps its name while its trigger shows the short one", () => {
    const tab = build("en");
    expect(q(tab.el, ".yui-chat-type").getAttribute("aria-label")).toBe(t("svc.chat_aria"));
  });

  it("the settings window may open exactly the panel's link URLs through the opener", () => {
    const cap = JSON.parse(readFileSync("src-tauri/capabilities/settings.json", "utf8"));
    const grant = cap.permissions.find(
      (p: { identifier?: string }) => p.identifier === "opener:allow-open-url",
    );
    expect(grant.allow).toEqual([
      { url: CARD_GUIDE_URL },
      { url: "https://fish.audio/app/api-keys/" },
      { url: "https://aistudio.google.com/apikey" },
      { url: "https://www.alibabacloud.com/help/en/model-studio/get-api-key" },
      { url: "https://hub.vroid.com/en/users/36144806" },
      { url: "https://hermes-agent.nousresearch.com/docs/getting-started/installation" },
      { url: "https://docs.openclaw.ai/install" },
      {
        url: "https://github.com/yw0nam/YUI/blob/v*/integrations/hermes/platform/yui/skills/yui-platform-install/SKILL.md",
      },
      {
        url: "https://github.com/yw0nam/YUI/blob/v*/integrations/openclaw/skills/yui-openclaw-setup/SKILL.md",
      },
      { url: "x-apple.systempreferences:com.apple.LoginItems-Settings.extension" },
      { url: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture" },
      { url: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility" },
      { url: "ms-settings:startupapps" },
    ]);
  });
});
