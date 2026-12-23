// @vitest-environment jsdom
// The settings panel's six tabs: ids, labels, icons, keyboard, default tab, entry hooks and the strip.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../contract";
import { createChatHistoryStore } from "../../../io/chat/conversation/chat-history-store";
import { createPresetRegistry } from "../../../settings/preset/preset-registry";
import { createVadSettings } from "../../../settings/voice/vad-settings";
import { setLocale } from "../../../ui/i18n";
import { createQuickControls } from "./quick-controls";
import { defaultQcArgs, fakePlugins } from "./test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function press(el: Element, key: string) {
  await act(async () => {
    fireEvent.keyDown(el, { key });
  });
}

const TAB_IDS = ["talk", "voice", "character", "movement", "connection", "general"] as const;

describe("createQuickControls — the six tabs", () => {
  let mount: HTMLElement;
  let vad: ReturnType<typeof createVadSettings>;

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    mount = document.createElement("div");
    document.body.appendChild(mount);
    vad = createVadSettings();
    try {
      globalThis.localStorage?.clear();
    } catch {
      /* Ignore environments without localStorage */
    }
    setLocale("en");
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    setLocale("en");
  });

  function buildQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    return createQuickControls({
      ...defaultQcArgs(mount),
      vad,
      ...extra,
    });
  }

  function tabs(qc: ReturnType<typeof createQuickControls>): HTMLButtonElement[] {
    return Array.from(qc.el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  }

  function panelFor(
    qc: ReturnType<typeof createQuickControls>,
    tab: HTMLButtonElement,
  ): HTMLElement {
    return qc.el.querySelector<HTMLElement>(`#${tab.getAttribute("aria-controls")}`)!;
  }

  it("draws the six tabs in order with their names, sticker icons and panels", () => {
    const qc = buildQc();
    qc.open();

    const t = tabs(qc);
    expect(t.map((tab) => tab.id)).toEqual(TAB_IDS.map((id) => `yui-tab-${id}`));
    expect(t.map((tab) => tab.getAttribute("aria-label"))).toEqual([
      "Talk first",
      "Voice",
      "Character",
      "Movement",
      "Connection",
      "General",
    ]);
    expect(
      Object.fromEntries(
        t.map((tab) => [
          tab.id.replace("yui-tab-", ""),
          tab.querySelector("[data-icon]")?.getAttribute("data-icon"),
        ]),
      ),
    ).toEqual({
      talk: "talk",
      voice: "voice",
      character: "char",
      movement: "move",
      connection: "conn",
      general: "general",
    });
    expect(qc.el.querySelectorAll('[role="tabpanel"]').length).toBe(6);
    for (const tab of t) {
      const panel = panelFor(qc, tab);
      expect(panel).not.toBeNull();
      expect(panel.getAttribute("role")).toBe("tabpanel");
      expect(panel.getAttribute("aria-labelledby")).toBe(tab.id);
    }

    qc.dispose();
  });

  it("opens on talk by default and on connection while chat is unconfigured", () => {
    const configured = buildQc();
    configured.open();
    expect(configured.selectedTab()).toBe("talk");
    expect(configured.el.querySelector("#yui-tab-talk")?.getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(configured.el.querySelector<HTMLElement>("#yui-panel-talk")?.hidden).toBe(false);
    configured.dispose();

    const firstRun = buildQc({ openOnConnection: true });
    firstRun.open();
    expect(firstRun.selectedTab()).toBe("connection");
    expect(firstRun.el.querySelector("#yui-tab-connection")?.getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(firstRun.el.querySelector<HTMLElement>("#yui-panel-connection")?.hidden).toBe(false);
    firstRun.dispose();
  });

  it("clicking a tab switches the active panel, aria-selected and hidden", () => {
    const qc = buildQc();
    qc.open();

    const t = tabs(qc);
    expect(t).toHaveLength(6);
    const target = qc.el.querySelector<HTMLButtonElement>("#yui-tab-general")!;
    target.click();

    expect(target.getAttribute("aria-selected")).toBe("true");
    expect(panelFor(qc, target).hidden).toBe(false);
    for (const tab of t) {
      if (tab === target) continue;
      expect(tab.getAttribute("aria-selected")).toBe("false");
      expect(panelFor(qc, tab).hidden).toBe(true);
    }

    qc.dispose();
  });

  it("Right and Left move the active tab and wrap at the ends; Home and End jump", async () => {
    const qc = buildQc();
    qc.open();

    const t = tabs(qc);
    t[0].focus();

    await press(t[0], "ArrowRight");
    expect(t[1].getAttribute("aria-selected")).toBe("true");
    expect(t[0].tabIndex).toBe(-1);
    expect(t[1].tabIndex).toBe(0);
    expect(panelFor(qc, t[1]).hidden).toBe(false);

    await press(t[1], "ArrowLeft");
    expect(t[0].getAttribute("aria-selected")).toBe("true");

    await press(t[0], "ArrowLeft");
    expect(t[5].getAttribute("aria-selected")).toBe("true");

    await press(t[5], "ArrowRight");
    expect(t[0].getAttribute("aria-selected")).toBe("true");

    await press(t[0], "End");
    expect(t[5].getAttribute("aria-selected")).toBe("true");
    expect(panelFor(qc, t[5]).hidden).toBe(false);

    await press(t[5], "Home");
    expect(t[0].getAttribute("aria-selected")).toBe("true");
    expect(panelFor(qc, t[0]).hidden).toBe(false);

    qc.dispose();
  });

  it("open({ page }) lands on the requested tab and focuses it without a visible focus ring", () => {
    const qc = buildQc();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    qc.open({ page: "connection" });

    const connection = tabs(qc).find((tab) => tab.id === "yui-tab-connection");
    expect(connection).toBeDefined();
    expect(connection?.getAttribute("aria-selected")).toBe("true");
    expect(connection && panelFor(qc, connection).hidden).toBe(false);
    expect(document.activeElement).toBe(connection);
    expect(focus).toHaveBeenLastCalledWith(expect.objectContaining({ focusVisible: false }));

    qc.dispose();
  });

  it("selectedTab() names the tab the user is on", () => {
    const qc = buildQc();
    qc.open();
    expect(qc.selectedTab()).toBe("talk");

    qc.el.querySelector<HTMLButtonElement>("#yui-tab-general")!.click();
    expect(qc.selectedTab()).toBe("general");

    qc.dispose();
  });

  it("keeps exactly one panel visible at all times", () => {
    const qc = buildQc();
    qc.open();

    const t = tabs(qc);
    expect(t).toHaveLength(6);
    for (const tab of t) {
      tab.click();
      const visible = t.filter((x) => !panelFor(qc, x).hidden);
      expect(visible.length).toBe(1);
      expect(visible[0]).toBe(tab);
    }

    qc.dispose();
  });

  it("shows the workspace strip over the tabs with two characters and hides it with one", () => {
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
    const two = buildQc({ presetRegistry: createPresetRegistry() });
    two.open();
    expect(two.el.querySelector(".yui-preset")).not.toBeNull();
    two.dispose();

    localStorage.clear();
    const one = buildQc({ presetRegistry: createPresetRegistry() });
    one.open();
    expect(one.el.querySelector(".yui-preset")).toBeNull();
    one.dispose();
  });

  it("runs the entry hooks of the sub-pages a tab holds", async () => {
    const { host, manage } = fakePlugins();
    const checkSttServer = vi.fn(async () => ({ kind: "ok" as const }));
    const qc = buildQc({
      plugins: { host, manage },
      getEndpoints: () =>
        ({
          chat_base_url: "",
          stt_base_url: "http://stt.test/v1",
          tts_base_url: "",
        }) as unknown as EndpointsConfig,
      checkSttServer,
      transcript: createChatHistoryStore(),
    });
    qc.open();
    expect(manage.catalog).not.toHaveBeenCalled();
    expect(checkSttServer).not.toHaveBeenCalled();

    await act(async () => {
      qc.el.querySelector<HTMLButtonElement>("#yui-tab-voice")!.click();
      await new Promise<void>((r) => setTimeout(r, 0));
    });
    expect(checkSttServer).toHaveBeenCalledTimes(1);
    const line = qc.el.querySelector<HTMLElement>(
      '#yui-panel-voice [data-svc="stt"] .yui-chat-status',
    );
    expect(line?.hidden).toBe(false);
    expect(line?.textContent).toContain("Connected · stt.test");

    await act(async () => {
      qc.el.querySelector<HTMLButtonElement>("#yui-tab-connection")!.click();
      await new Promise<void>((r) => setTimeout(r, 0));
    });
    expect(manage.catalog).toHaveBeenCalledTimes(1);
    expect(
      Array.from(
        qc.el.querySelectorAll("#yui-panel-connection .yui-sec__title"),
        (h) => h.textContent,
      ),
    ).toContain("Installed plugins");

    qc.dispose();
  });
});
