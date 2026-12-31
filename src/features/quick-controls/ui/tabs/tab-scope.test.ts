// @vitest-environment jsdom
// Scope: each tab states its first group's scope beside its title, and a group with another scope
// states its own beside its heading.

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChatHistoryStore } from "../../../../io/chat/conversation/chat-history-store";
import { createPresetRegistry } from "../../../../settings/preset/preset-registry";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs, fakePlugins } from "../test-helpers";

const TAB_IDS = ["talk", "voice", "character", "movement", "connection", "general"] as const;

describe("createQuickControls — scope", () => {
  let mount: HTMLElement;

  beforeEach(() => {
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    localStorage.clear();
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
    setLocale("en");
    mount = document.createElement("div");
    document.body.appendChild(mount);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function build() {
    const { host, manage } = fakePlugins();
    return createQuickControls({
      ...defaultQcArgs(mount),
      transcript: createChatHistoryStore(),
      plugins: { host, manage },
      presetRegistry: createPresetRegistry(),
    });
  }

  function headingScope(qc: ReturnType<typeof createQuickControls>): string | null | undefined {
    return qc.el.querySelector(".yui-quick__heading .yui-tabpanel__scope")?.textContent;
  }

  function groupScopes(
    qc: ReturnType<typeof createQuickControls>,
    tab: string,
  ): (string | null | undefined)[] {
    return [...qc.el.querySelectorAll<HTMLElement>(`#yui-panel-${tab} .yui-tabgroup`)].map(
      (group) => group.querySelector(".yui-tabgroup__scope")?.textContent,
    );
  }

  it.each([
    ["talk", "Applies to every character"],
    ["voice", "Applies to natsume only"],
    ["character", "Applies to natsume only"],
    ["movement", "Applies to every character"],
    ["connection", "Applies to natsume only"],
    ["general", "Applies to every character"],
  ] as const)("the %s tab states its scope once beside its title", (tab, text) => {
    const qc = build();
    qc.open({ page: tab });

    expect(qc.el.querySelectorAll(".yui-quick__heading .yui-tabpanel__scope")).toHaveLength(1);
    expect(headingScope(qc)).toBe(text);
    qc.dispose();
  });

  it("states a differing group's scope beside its heading and none for the rest", () => {
    const qc = build();
    qc.open();

    expect(groupScopes(qc, "talk")).toEqual([undefined]);
    expect(groupScopes(qc, "voice")).toEqual([
      undefined,
      "Applies to every character",
      undefined,
      "Applies to every character",
    ]);
    expect(groupScopes(qc, "character")).toEqual([
      undefined,
      "Applies to every character",
      undefined,
    ]);
    expect(groupScopes(qc, "movement")).toEqual([undefined, undefined, undefined]);
    expect(groupScopes(qc, "connection")).toEqual([
      undefined,
      "Applies to every character",
      "Applies to every character",
      undefined,
    ]);
    expect(groupScopes(qc, "general")).toEqual([undefined, undefined, "Applies to natsume only"]);
    qc.dispose();
  });

  it("follows the edited character's renamed name on every scope line", () => {
    const registry = createPresetRegistry();
    const qc = createQuickControls({
      ...defaultQcArgs(mount),
      presetRegistry: registry,
    });
    qc.open({ page: "voice" });
    expect(headingScope(qc)).toBe("Applies to natsume only");

    act(() => registry.rename("aaaa0001", "Mio"));

    expect(headingScope(qc)).toBe("Applies to Mio only");
    qc.dispose();
  });

  it("draws no scope line without a preset registry", () => {
    const qc = createQuickControls(defaultQcArgs(mount));
    qc.open();
    for (const tab of TAB_IDS) {
      qc.open({ page: tab });
      expect(qc.el.querySelector(`#yui-panel-${tab} .yui-tabgroup`)).not.toBeNull();
      expect(qc.el.querySelector(".yui-tabpanel__scope")).toBeNull();
      expect(qc.el.querySelector(".yui-tabgroup__scope")).toBeNull();
    }
    qc.dispose();
  });
});
