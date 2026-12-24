// @vitest-environment jsdom
// The Character tab through the panel: what stands at rest, what each row opens, that a row at rest
// follows its stores, and the states that hold a row.

import { fireEvent, within } from "@testing-library/react";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_CARD, type PersonaConfig } from "../../../../../config/validators/persona/types";
import { createDominantHandSettings } from "../../../../../settings/avatar/dominant-hand-settings";
import { createAgentSettings } from "../../../../../settings/backend/agent-settings";
import { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { createMessageWindowSettings } from "../../../../../settings/panels/message-window-settings";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import { createPetWindows } from "../../../../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../../../../settings/preset/preset-registry";
import { createRelationsStore } from "../../../../../settings/relations/relations-store";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import {
  defaultQcArgs,
  inMemoryAgentStorage,
  makeVrmSelection,
  pressSlider,
} from "../../test-helpers";

const { log } = vi.hoisted(() => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../../../logger", () => ({ createLogger: () => log }));

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CARD = {
  ...EMPTY_CARD,
  name: "Haneul",
  description: "{{char}} lives on the desktop.",
  personality: "Calm, {{user}}'s roommate\nLikes tea",
  first_mes: "Hello",
  alternate_greetings: ["Hi", ""],
};
const PERSONA: PersonaConfig = {
  framing: { en: "f", ja: "f", ko: "f" },
  user_fallback: { en: "User", ja: "ユーザー", ko: "사용자" },
  cards: { en: CARD, ja: CARD, ko: CARD },
};

describe("createQuickControls — the Character tab", () => {
  let qc: ReturnType<typeof createQuickControls>;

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
        active: "default",
        list: [
          { id: "default", name: "Haneul" },
          { id: "bbbb0002", name: "Sora" },
        ],
      }),
    );
    log.info.mockClear();
    setLocale("en");
    // The detached bubble's row renders only where a second window can exist.
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
  });

  afterEach(() => {
    act(() => qc.dispose());
    delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function build(extra: Partial<Parameters<typeof createQuickControls>[0]> = {}) {
    const stores = {
      agentSettings: createAgentSettings({ storage: inMemoryAgentStorage() }),
      endpointsSettings: createEndpointsSettings(),
      vrmSelection: makeVrmSelection(),
      petWindows: createPetWindows(),
      relationsStore: createRelationsStore({
        storage: {
          load: () => ({ user: { value: 5, updated_at: 0, log: [] } }),
          save: () => {},
        },
      }),
      relationsSwitch: createFlagSettings(true),
      moodSwitch: createFlagSettings(true),
      unifiedChatSwitch: createFlagSettings(false),
      oneVoiceSettings: createFlagSettings(true),
    };
    const mount = document.body.appendChild(document.createElement("div"));
    const dominantHandSettings = createDominantHandSettings({
      storage: { load: () => null, save: () => {} },
    });
    qc = createQuickControls({
      ...defaultQcArgs(mount),
      ...stores,
      presetRegistry: createPresetRegistry(),
      getPersona: () => PERSONA,
      dominantHandSettings,
      messageWindowSettings: createMessageWindowSettings(),
      onResetViewpoint: () => {},
      motionsSection: () => createElement("div", { className: "probe-motions" }),
      ...extra,
    });
    act(() => qc.open({ page: "character" }));
    return { ...stores, dominantHandSettings };
  }

  const tab = () => qc.el.querySelector<HTMLElement>("#yui-panel-character")!;
  const advanced = () => tab().querySelector<HTMLDetailsElement>(".yui-tabadvanced__fold")!;
  const ROWS = ".yui-row, .yui-disclosure-row";
  const nameOf = (row: Element) => row.querySelector(".yui-row__label")?.textContent ?? "";
  const topRows = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLElement>(ROWS)].filter((r) => !r.parentElement?.closest(ROWS));

  /** What a closed row says: its value, its field's text, its buttons, its picked option or its switch. */
  function shownBy(row: HTMLElement): string {
    if (row.matches(".yui-disclosure-row"))
      return row.querySelector(".yui-disclosure-row__value")?.textContent ?? "";
    const input = row.querySelector<HTMLInputElement>("input[type=text]");
    if (input) return input.value;
    const picked = row.querySelector('[role=radio][aria-checked="true"]');
    if (picked) return picked.textContent ?? "";
    const state = row.querySelector(".yui-chars__meta");
    if (state) return state.textContent ?? "";
    const toggle = row.querySelector("[role=switch]");
    if (toggle) return toggle.getAttribute("aria-checked") === "true" ? "on" : "off";
    return [...row.querySelectorAll("button")].map((b) => b.textContent).join(" | ");
  }
  const listOf = (root: HTMLElement) => topRows(root).map((row) => [nameOf(row), shownBy(row)]);

  /** The row that opens in place under `name`; its absence is the failure. */
  function fold(name: string): HTMLElement {
    const folds = [...tab().querySelectorAll<HTMLElement>(".yui-disclosure-row")];
    expect(folds.map(nameOf)).toContain(name);
    return folds.find((row) => nameOf(row) === name)!;
  }
  function open(name: string): HTMLElement {
    const row = fold(name);
    act(() => row.querySelector("summary")!.click());
    expect(row.querySelector("details")!.open).toBe(true);
    return row;
  }
  /** The names of what a row's body holds: its fields, switches, sliders, radios and buttons. */
  const bodyNames = (row: HTMLElement) => {
    const body = within(row.querySelector<HTMLElement>(".yui-disclosure-row__body")!);
    return ["textbox", "switch", "slider", "radio", "button", "link"].flatMap((role) =>
      body.queryAllByRole(role).map((el) => {
        const label = el.id && row.querySelector(`label[for="${el.id}"]`)?.textContent;
        return `${role} ${label || el.getAttribute("aria-label") || el.textContent}`;
      }),
    );
  };

  it("shows nine names with their values at rest and no sentence", () => {
    build();
    const main = [...tab().querySelectorAll<HTMLElement>(".yui-tabgroup")].filter(
      (group) => !advanced().contains(group),
    );

    expect(main.flatMap(listOf)).toEqual([
      ["Name", "Haneul"],
      ["Look", "Carlotta"],
      ["Personality", "Calm, User's roommate"],
      ["How she feels", "warm"],
      ["Haneul", "Main window"],
      ["Sora", "Off"],
      ["Add or manage characters", ""],
      ["Group chat", "Unified window off"],
      ["Mood and relations", "On"],
    ]);
    const sentences = [...tab().querySelectorAll("p, .yui-row__sub")].filter(
      (el) => !el.closest("[hidden], details"),
    );
    expect(sentences.map((el) => el.textContent)).toEqual([]);
  });

  it("holds the rare rows in Advanced, with their values", () => {
    build();

    expect(listOf(advanced())).toEqual([
      ["Send personality to the agent", "on"],
      ["Greetings", "2"],
      ["Example dialogue and instructions", "Empty"],
      ["Character file", "Import… | Export…"],
      ["Dominant hand", "Right"],
      ["Viewpoint", "Reset to front"],
      ["Detach the bubble and input", "off"],
    ]);
    expect(advanced().querySelector(".probe-motions")).not.toBeNull();
  });

  it.each([
    [
      "Look",
      [
        "radio CarlottaIn use",
        "radio Aria",
        "radio Mirai",
        "button Add from file…",
        "link Find models on VRoid Hub",
      ],
    ],
    [
      "Personality",
      ["textbox Description", "textbox Personality", "textbox Scenario", "button Reset to default"],
    ],
    [
      "How she feels",
      ["slider How Haneul feels toward you", "slider How Haneul feels toward Sora"],
    ],
    [
      "Add or manage characters",
      [
        "button Rename Haneul",
        "button Rename Sora",
        "button Delete Sora",
        "button Show in main window",
        "button New character",
      ],
    ],
    ["Group chat", ["switch One chat for everyone", "switch One voice at a time"]],
    ["Mood and relations", ["switch Show mood", "switch Build relations"]],
    [
      "Greetings",
      [
        "textbox Greeting 1",
        "textbox Greeting 2",
        "textbox Greeting 3",
        "button Remove",
        "button Remove",
        "button Add greeting",
      ],
    ],
    [
      "Example dialogue and instructions",
      ["textbox Example dialogue", "textbox Instructions", "textbox Post-history instructions"],
    ],
  ])("a press on %s opens what it holds", (name, held) => {
    build();
    act(() => {
      advanced().open = true;
    });

    expect(bodyNames(open(name))).toEqual(held);
  });

  it("takes a click on the dominant hand row and writes the store", () => {
    const { dominantHandSettings } = build();
    act(() => {
      advanced().open = true;
    });
    const row = topRows(advanced()).find((r) => nameOf(r) === "Dominant hand")!;
    expect(row).toBeDefined();
    expect(dominantHandSettings.get().hand).toBe("right");
    fireEvent.click(within(row).getByRole("radio", { name: "Left" }));
    expect(dominantHandSettings.get().hand).toBe("left");
  });

  it.each([
    [
      "Unified chat",
      "Group chat",
      ".yui-unified-switch",
      "unifiedChatSwitch",
      "unified_chat_toggle",
    ],
    ["Mood", "Mood and relations", ".yui-mood-switch", "moodSwitch", "mood_toggle"],
    [
      "Relations",
      "Mood and relations",
      ".yui-relations-switch",
      "relationsSwitch",
      "relations_toggle",
    ],
  ] as const)("the %s switch flips its store and logs %s", (name, rowName, selector, storeKey, logKey) => {
    const stores = build();
    const store = stores[storeKey];
    const before = store.get().enabled;
    const sw = open(rowName).querySelector<HTMLButtonElement>(selector);
    expect(sw).not.toBeNull();

    act(() => sw!.click());

    expect(store.get().enabled).toBe(!before);
    expect(log.info).toHaveBeenCalledWith(logKey, { enabled: !before });
    void name;
  });

  it("keeps the Unified chat row on the WebSocket API", () => {
    const { endpointsSettings } = build();
    act(() => endpointsSettings.set({ chat_api: "websocket" }));

    const row = open("Group chat").querySelector(".yui-unified-switch");

    expect(row).not.toBeNull();
    expect(row?.closest("[hidden]")).toBeNull();
  });

  it("the closed rows follow what changes in them", () => {
    const { unifiedChatSwitch, moodSwitch, vrmSelection, petWindows } = build();
    const field = (row: HTMLElement, label: string) => within(row).getByLabelText(label);

    fireEvent.input(field(open("Personality"), "Personality"), { target: { value: "\nBrave" } });
    fireEvent.input(field(open("Greetings"), "Greeting 3"), { target: { value: "Hey" } });
    fireEvent.input(field(open("Example dialogue and instructions"), "Instructions"), {
      target: { value: "Be brief" },
    });
    pressSlider(within(open("How she feels")).getAllByRole("slider")[0]!, 0.85).release();
    act(() => {
      vrmSelection.select("aria");
      unifiedChatSwitch.setEnabled(true);
      moodSwitch.setEnabled(false);
      petWindows.open("bbbb0002");
    });

    expect(
      [
        "Personality",
        "Greetings",
        "Example dialogue and instructions",
        "Look",
        "How she feels",
        "Group chat",
        "Mood and relations",
      ].map((name) => shownBy(fold(name))),
    ).toEqual([
      "Brave",
      "3",
      "Instructions",
      "Aria",
      "close",
      "Unified window on",
      "Relations only",
    ]);
    expect(listOf(tab())).toContainEqual(["Sora", "On the desktop"]);
  });

  it("asks before it resets the card, and Escape takes the question back", () => {
    const { agentSettings } = build();
    act(() => agentSettings.updateCard({ description: "mine" }, CARD));
    const row = open("Personality");
    const press = (name: string) =>
      act(() => within(row).getByRole<HTMLButtonElement>("button", { name }).click());

    press("Reset to default");
    expect(agentSettings.get().card?.description).toBe("mine");
    act(() => void fireEvent.keyDown(document.body, { key: "Escape" }));
    press("Reset to default");
    expect(agentSettings.get().card?.description).toBe("mine");
    press("Reset greetings and instructions too?");

    expect(agentSettings.get().card).toBeNull();
    expect(
      within(row).getByRole<HTMLButtonElement>("button", { name: "Reset to default" }).disabled,
    ).toBe(true);
  });

  it("on WebSocket says the agent's own personality is used, and the reason leads to the transport", () => {
    const { endpointsSettings } = build();
    act(() => endpointsSettings.set({ chat_api: "websocket" }));

    expect(
      ["Personality", "Greetings", "Example dialogue and instructions"].map((name) =>
        shownBy(fold(name)),
      ),
    ).toEqual(["Uses the agent's own", "Not used", "Not used"]);
    const send = topRows(advanced())[0]!;
    expect(send.querySelector<HTMLButtonElement>("[role=switch]")!.disabled).toBe(true);
    expect(send.textContent).toContain("On WebSocket the agent uses its own personality.");

    const row = open("Personality");
    expect(within(row).getByLabelText<HTMLTextAreaElement>("Description").disabled).toBe(true);
    act(() => within(row).getByRole("button", { name: "Change transport" }).click());

    expect(qc.selectedTab()).toBe("connection");
    const transport = qc.el.querySelector<HTMLElement>(".yui-chat-type")!;
    expect(document.activeElement).toBe(transport);
    expect(transport.closest("details")!.open).toBe(true);
  });

  it("the personality row says so while it is not sent to the agent", () => {
    const { agentSettings } = build();

    act(() => agentSettings.setSendCard(false));

    expect(shownBy(fold("Personality"))).toBe("Not sent to the agent");
  });

  it("with relations off the feeling reads Off, and the opened row says the values stay", () => {
    const { relationsSwitch } = build();
    act(() => relationsSwitch.setEnabled(false));

    expect(shownBy(fold("How she feels"))).toBe("Off");
    expect(open("How she feels").querySelector(".yui-disclosure-row__body")!.textContent).toBe(
      "Build relations is off. Stored values are kept.",
    );
  });

  it("one chat for everyone says it needs two characters until a second one is on the desktop", () => {
    const { petWindows } = build();
    const row = open("Group chat");
    const needs = () => row.querySelector(".yui-row__sub")?.textContent;

    expect(needs()).toBe("Opens with two or more characters on the desktop");
    act(() => petWindows.open("bbbb0002"));
    expect(needs()).toBeUndefined();
  });

  it("a model that does not load says so under its row, and the closed row keeps the one in use", async () => {
    build({ swapVrm: async () => Promise.reject(new Error("broken")) });
    const row = open("Look");

    await act(async () => within(row).getByRole("radio", { name: "Aria" }).click());

    expect(within(row).getByRole("status").textContent).toBe(
      "Could not load this model. Reverted to the previous one.",
    );
    expect(shownBy(row)).toBe("Carlotta");
  });

  it("a lone character keeps the row that adds a second one", () => {
    localStorage.setItem(
      "yui.presets",
      JSON.stringify({ active: "default", list: [{ id: "default", name: "Haneul" }] }),
    );
    build();
    expect(qc.el.querySelector(".yui-preset")).toBeNull();

    const row = open("Add or manage characters");
    act(() => within(row).getByRole("button", { name: "New character" }).click());
    const name = within(row).getByRole<HTMLInputElement>("textbox", { name: "New character" });
    fireEvent.input(name, { target: { value: "Mina" } });
    fireEvent.keyDown(name, { key: "Enter" });

    expect(listOf(tab())).toContainEqual(["Mina", "Off"]);
  });

  it("search opens the closed row that holds a field", () => {
    build();
    const row = fold("Personality");

    fireEvent.change(qc.el.querySelector<HTMLInputElement>(".yui-search__input")!, {
      target: { value: "scenario" },
    });

    expect(row.querySelector("details")!.open).toBe(true);
    expect(row.hasAttribute("data-search-hidden")).toBe(false);
  });

  it("a group's help holds what its rows cannot say, and the link to the card guide", async () => {
    build();
    const text = async (title: string) => {
      const button = within(tab()).queryByRole("button", { name: `About ${title}`, hidden: true });
      expect(button).not.toBeNull();
      await act(async () => button!.click());
      return document.querySelector<HTMLElement>(".yui-toggletip__text")!;
    };

    const own = await text("Haneul");
    expect(own.textContent).toContain("the daily cap does not apply");
    expect(own.querySelector("a")?.getAttribute("href")).toBe(
      "https://yw0nam.github.io/YUI/guide/cards",
    );
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect((await text("Haneul's details")).textContent).toContain("{{char}} becomes her name");
  });
});
