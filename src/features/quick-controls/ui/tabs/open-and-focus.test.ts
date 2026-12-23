// @vitest-environment jsdom
// Every settings link lands on its tab and focuses its field, opening a closed disclosure on the way.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingsFocus, SettingsTab } from "../../../../settings/panels/settings-tabs";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs } from "../test-helpers";

type Request = Parameters<ReturnType<typeof createQuickControls>["open"]>[0];

const CASES: readonly {
  name: string;
  request: NonNullable<Request>;
  tab: SettingsTab;
  target: string | null;
  opens?: string;
  /** A chat server is set: what the user allows stands under a connection. */
  connected?: true;
}[] = [
  { name: "talk from the screen detail", request: { page: "talk" }, tab: "talk", target: null },
  { name: "voice from a synth failure", request: { page: "voice" }, tab: "voice", target: null },
  {
    name: "voice input from the push-to-talk failure",
    request: { page: "voice", focus: "voice_input" },
    tab: "voice",
    target: ".yui-voice-switch",
  },
  {
    name: "character from the Character menu's Body",
    request: { page: "character" },
    tab: "character",
    target: null,
  },
  {
    name: "movement from a tab request",
    request: { page: "movement" },
    tab: "movement",
    target: null,
  },
  {
    name: "connection from the first-run hint",
    request: { page: "connection" },
    tab: "connection",
    target: null,
  },
  {
    name: "the chat key from a turn error",
    request: { page: "connection", focus: "chat_key" },
    tab: "connection",
    target: "#yui-chatkey-input",
    opens: "#yui-panel-connection details.yui-tabadvanced__fold",
  },
  {
    name: "permissions from the capture detail",
    request: { page: "connection", focus: "permissions" },
    tab: "connection",
    target: ".yui-screenshot-switch",
    connected: true,
  },
  {
    name: "general from the login question",
    request: { page: "general" },
    tab: "general",
    target: null,
  },
];

describe("createQuickControls — a link's tab and focus", () => {
  let mount: HTMLElement;

  beforeEach(() => {
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    try {
      globalThis.localStorage?.clear();
    } catch {
      /* Ignore environments without localStorage */
    }
    setLocale("en");
    mount = document.createElement("div");
    document.body.appendChild(mount);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it.each(CASES)("$name lands on $tab and focuses its target", ({
    request,
    tab,
    target,
    opens,
    connected,
  }) => {
    const args = defaultQcArgs(mount);
    if (connected) args.endpointsSettings.set({ chat_base_url: "http://127.0.0.1:8646" });
    const qc = createQuickControls(args);
    qc.open();
    expect(qc.el.querySelectorAll(".yui-tabs__tab")).toHaveLength(6);

    qc.open(request);

    expect(qc.selectedTab()).toBe(tab);
    const panel = qc.el.querySelector<HTMLElement>(`#yui-panel-${tab}`)!;
    expect(panel.hidden).toBe(false);
    if (opens) expect(qc.el.querySelector<HTMLDetailsElement>(opens)!.open).toBe(true);
    if (target) {
      const el = qc.el.querySelector<HTMLElement>(target)!;
      expect(document.activeElement).toBe(el);
      expect(el.closest("[hidden]")).toBeNull();
    } else {
      expect(document.activeElement).toBe(qc.el.querySelector(`#yui-tab-${tab}`));
    }

    qc.dispose();
  });

  it("opens a closed disclosure that holds the focus target before focusing it", () => {
    const qc = createQuickControls(defaultQcArgs(mount));
    qc.open();
    expect(qc.el.querySelectorAll(".yui-tabs__tab")).toHaveLength(6);
    const hand = qc.el.querySelector<HTMLDetailsElement>(
      "#yui-panel-connection details.yui-tabadvanced__fold",
    )!;
    expect(hand.open).toBe(false);

    qc.open({ page: "connection", focus: "chat_key" satisfies SettingsFocus });

    expect(hand.open).toBe(true);
    expect(document.activeElement?.id).toBe("yui-chatkey-input");
    qc.dispose();
  });
});
