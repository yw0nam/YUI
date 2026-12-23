// @vitest-environment jsdom
// Each composed page is a group in its tab; a group with a different scope says so beside its heading.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChatHistoryStore } from "../../../../io/chat/conversation/chat-history-store";
import { createPresetRegistry } from "../../../../settings/preset/preset-registry";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs, fakePlugins } from "../test-helpers";

describe("createQuickControls — tab groups", () => {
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

  function build(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    const { host, manage } = fakePlugins();
    return createQuickControls({
      ...defaultQcArgs(mount),
      transcript: createChatHistoryStore(),
      plugins: { host, manage },
      presetRegistry: createPresetRegistry(),
      ...extra,
    });
  }

  const groups = (qc: ReturnType<typeof createQuickControls>, tab: string) => [
    ...qc.el.querySelectorAll<HTMLElement>(`#yui-panel-${tab} .yui-tabgroup`),
  ];

  it("wraps every composed page in a group inside its tab's panel", () => {
    const qc = build();
    qc.open();

    expect(groups(qc, "talk")).toHaveLength(1);
    expect(groups(qc, "voice")).toHaveLength(2);
    expect(groups(qc, "character")).toHaveLength(3);
    expect(groups(qc, "movement")).toHaveLength(1);
    expect(groups(qc, "connection")).toHaveLength(4);
    expect(groups(qc, "general")).toHaveLength(3);
    for (const tab of ["talk", "voice", "character", "movement", "connection", "general"]) {
      for (const group of groups(qc, tab)) {
        expect(group.firstElementChild).not.toBeNull();
      }
    }
    qc.dispose();
  });

  it("puts a group's scope line beside its heading only when its scope differs from the tab's", () => {
    const qc = build();
    qc.open();

    const voice = groups(qc, "voice");
    expect(voice[0]?.querySelector(".yui-tabgroup__scope")).toBeNull();
    expect(voice[1]?.querySelector(".yui-tabgroup__scope")?.textContent).toBe(
      "Applies to every character",
    );

    const connection = groups(qc, "connection");
    expect(connection.map((g) => g.querySelector(".yui-tabgroup__scope")?.textContent)).toEqual([
      undefined,
      "Applies to every character",
      "Applies to every character",
      undefined,
    ]);

    const general = groups(qc, "general");
    expect(general.map((g) => g.querySelector(".yui-tabgroup__scope")?.textContent)).toEqual([
      undefined,
      undefined,
      "Applies to natsume only",
    ]);
    qc.dispose();
  });

  it("leaves out a sub-page group when its store is absent", () => {
    const qc = build({ transcript: undefined, plugins: undefined });
    qc.open();

    expect(groups(qc, "connection")).toHaveLength(3);
    expect(groups(qc, "general")).toHaveLength(2);
    qc.dispose();
  });
});
