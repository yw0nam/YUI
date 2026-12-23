// @vitest-environment jsdom
// Preset header, manage popover, and per-tab scope line, through the panel mount.

import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { createElement, createRef } from "react";
import { flushSync } from "react-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_CARD, type PersonaConfig } from "../../../../config/validators/persona/types";
import { createAgentNotifySettings } from "../../../../settings/backend/agent-notify-settings";
import {
  createAgentSettings,
  localStorageAgentStorage,
} from "../../../../settings/backend/agent-settings";
import { presetIdForWindow } from "../../../../settings/preset/active-preset";
import {
  clearWindowLive,
  createPetWindows,
  setWindowLive,
} from "../../../../settings/preset/pet-windows";
import {
  createPresetRegistry,
  type PresetRegistry,
} from "../../../../settings/preset/preset-registry";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs, keyboardFocus, shownTip } from "../test-helpers";
import { createEditedPreset } from "./edited-preset";
import { closeDialogs, stubModalDialog } from "./photo-dialog/test-helpers";
import { PresetHeader, type PresetHeaderHandle } from "./preset-header";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("createQuickControls — presets", () => {
  beforeAll(stubModalDialog);

  let mount: HTMLElement;
  let registry: PresetRegistry;
  let qc: ReturnType<typeof createQuickControls>;
  let onCloseWindow: ReturnType<typeof vi.fn<() => void>>;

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
          { id: "bbbb0002", name: "perlica" },
        ],
      }),
    );
    setLocale("en");
    mount = document.createElement("div");
    document.body.appendChild(mount);
    registry = createPresetRegistry({ newId: () => "cccc0003" });
    onCloseWindow = vi.fn<() => void>();
    qc = createQuickControls({ ...defaultQcArgs(mount), presetRegistry: registry, onCloseWindow });
    qc.open();
  });

  afterEach(() => {
    act(() => closeDialogs());
    history.replaceState(null, "", "/");
    act(() => qc.dispose());
    registry.dispose();
    mount.remove();
  });

  function rebuild(boundId: string | null = null) {
    if (boundId) history.replaceState(null, "", `/?preset=${boundId}`);
    qc.dispose();
    const petWindows = createPetWindows();
    const args = defaultQcArgs(mount);
    qc = createQuickControls({
      ...args,
      presetRegistry: registry,
      petWindows,
      boundId,
    });
    qc.open();
    return petWindows;
  }

  function editing(edit: string, onEditTarget = vi.fn(), boundId: string | null = null) {
    history.replaceState(null, "", `/?${boundId ? `preset=${boundId}&` : ""}edit=${edit}`);
    qc.dispose();
    const petWindows = createPetWindows();
    qc = createQuickControls({
      ...defaultQcArgs(mount),
      presetRegistry: registry,
      petWindows,
      boundId,
      onEditTarget,
    });
    qc.open();
    return { petWindows, onEditTarget };
  }

  const heads = () => [...qc.el.querySelectorAll<HTMLButtonElement>(".yui-chead__item")];
  const head = (name: string) =>
    heads().find((b) => b.querySelector(".yui-chead__name")?.textContent === name)!;
  const headById = (id: string) => heads().find((b) => b.dataset.presetId === id)!;

  const persona: PersonaConfig = {
    framing: { en: "f", ja: "f", ko: "f" },
    user_fallback: { en: "User", ja: "ユーザー", ko: "사용자" },
    cards: {
      en: { ...EMPTY_CARD, name: "Yui" },
      ja: { ...EMPTY_CARD, name: "Yui" },
      ko: { ...EMPTY_CARD, name: "Yui" },
    },
  };

  it("the header lists every character with its card name and window state, without transport or relation line", () => {
    qc.dispose();
    const petWindows = createPetWindows();
    act(() => petWindows.open("bbbb0002"));
    history.replaceState(null, "", "/?edit=aaaa0001");
    qc = createQuickControls({
      ...defaultQcArgs(mount),
      presetRegistry: registry,
      petWindows,
      getPersona: () => persona,
    });
    qc.open();

    expect(
      heads().map((b) => [
        b.querySelector(".yui-chead__name")?.textContent,
        b.querySelector(".yui-chead__meta")?.textContent,
      ]),
    ).toEqual([
      ["Yui", "Off"],
      ["natsume", "Main window"],
      ["perlica", "Window open"],
    ]);
    expect(qc.el.querySelector(".yui-preset__rel")).toBeNull();
  });

  it("clicking a character hands its id over without activating; an off one is dimmed and clickable", () => {
    const { onEditTarget } = editing("aaaa0001");

    expect(head("natsume").getAttribute("aria-current")).toBe("true");
    expect([
      headById("default").classList.contains("is-off"),
      headById("default").disabled,
    ]).toEqual([true, false]);
    head("perlica").click();

    expect(onEditTarget).toHaveBeenCalledWith("bbbb0002");
    expect(registry.get().active).toBe("aaaa0001");
  });

  it("the header and the scope lines name the ?edit= preset, not the active one", () => {
    editing("bbbb0002");

    expect(head("perlica").getAttribute("aria-current")).toBe("true");
    expect(qc.el.querySelector(".yui-quick__heading .yui-tabpanel__scope")?.textContent).toBe(
      "Applies to every character",
    );
    act(() => qc.open({ page: "connection" }));
    expect(qc.el.querySelector(".yui-quick__heading .yui-tabpanel__scope")?.textContent).toBe(
      "Applies to perlica only",
    );

    expect(registry.get().active).toBe("aaaa0001");
  });

  it("a non-active row offers Show in main window, disabled while its window is open", () => {
    const { petWindows } = editing("bbbb0002");
    act(() => petWindows.open("default"));
    openManage();
    const buttons = (id: string) =>
      Array.from(rowById(id).querySelectorAll<HTMLButtonElement>(".yui-preset-row__window"));

    expect(buttons("default").map((b) => [b.textContent, b.disabled])).toEqual([
      ["Show in main window", true],
    ]);
    expect(buttons("aaaa0001")).toEqual([]);
    act(() => buttons("bbbb0002")[0]!.click());

    expect(registry.get().active).toBe("bbbb0002");
  });

  it("the note says where the edited character lives", () => {
    const note = () => $(".yui-preset__note").textContent;
    editing("aaaa0001");
    expect(note()).toBe("natsume is in the main character window.");
    const { petWindows } = editing("bbbb0002");
    expect(note()).toBe("perlica is in no window now. Changes are saved and apply when it opens.");
    act(() => petWindows.open("bbbb0002"));
    expect(note()).toBe("perlica is open in its own window. Changes apply there at once.");
  });

  it("the edited preset leaving the registry sends the window to the active one", () => {
    const { onEditTarget } = editing("bbbb0002");

    act(() => registry.remove("bbbb0002"));

    expect(onEditTarget).toHaveBeenCalledTimes(1);
    expect(onEditTarget).toHaveBeenCalledWith("aaaa0001");
  });

  it("a bound window whose edited preset is deleted returns to its bound preset", () => {
    const { onEditTarget } = editing("bbbb0002", vi.fn(), "default");

    act(() => registry.remove("bbbb0002"));

    expect(onEditTarget).toHaveBeenCalledTimes(1);
    expect(onEditTarget).toHaveBeenCalledWith("default");
  });

  it("a new preset is seeded from the edited preset", () => {
    editing("bbbb0002");
    openManage();
    act(() =>
      (
        within($(".yui-preset-pop") as HTMLElement).getByRole("button", {
          name: "New character",
        }) as HTMLButtonElement
      ).click(),
    );

    expect($(".yui-preset-new .yui-row__sub").textContent).toBe(
      "Copies perlica's settings. Starts with an empty conversation.",
    );
  });

  it("the header owns its ingress settings subscription and releases it", () => {
    const agentNotifySettings = createAgentNotifySettings();
    const subscribe = agentNotifySettings.subscribe;
    const off = vi.fn();
    vi.spyOn(agentNotifySettings, "subscribe").mockImplementation((cb) => {
      const unsubscribe = subscribe(cb);
      return () => {
        off();
        unsubscribe();
      };
    });
    const root = document.body.appendChild(document.createElement("div"));
    const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    act(() => {
      render(
        createElement(PresetHeader, {
          edited: createEditedPreset(registry, presetIdForWindow(), () => {}),
          registry,
          log,
          agentNotifySettings,
          onEditTarget: vi.fn(),
          handle: createRef<PresetHeaderHandle>(),
        }),
        { container: root },
      );
    });
    act(() => root.querySelector<HTMLButtonElement>(".yui-preset__manage")!.click());
    expect(root.querySelector(".yui-preset-row__url")).toBeNull();
    act(() => agentNotifySettings.setEnabled(true));
    expect(root.querySelector('[data-preset-id="bbbb0002"] .yui-preset-row__url')).not.toBeNull();
    act(() => cleanup());
    expect(off).toHaveBeenCalledTimes(1);
  });

  it("refreshes open ingress controls when device settings change", () => {
    qc.dispose();
    const agentNotifySettings = createAgentNotifySettings();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    try {
      qc = createQuickControls({
        ...defaultQcArgs(mount),
        presetRegistry: registry,
        agentNotifySettings,
      });
      qc.open();
      openManage();
      expect(qc.el.querySelector(".yui-preset-row__url")).toBeNull();
      act(() => agentNotifySettings.setEnabled(true));
      expect(rowOf("perlica").querySelector(".yui-preset-row__url")).not.toBeNull();
      act(() => agentNotifySettings.setPort(9100));
      act(() => rowOf("perlica").querySelector<HTMLButtonElement>(".yui-preset-row__url")!.click());
      expect(writeText).toHaveBeenCalledWith("http://127.0.0.1:9100/presets/bbbb0002/signals");
      act(() => agentNotifySettings.setEnabled(false));
      expect(qc.el.querySelector(".yui-preset-row__url")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refreshes controls when a window opens and after the live key clears", () => {
    const petWindows = rebuild();
    openManage();
    act(() => petWindows.open("bbbb0002"));
    expect(rowOf("perlica").querySelector(".yui-preset-row__remove")).toBeNull();
    setWindowLive("pet-bbbb0002");
    act(() => petWindows.close("bbbb0002"));
    expect(rowOf("perlica").querySelector(".yui-preset-row__remove")).toBeNull();
    clearWindowLive("pet-bbbb0002");
    act(() => petWindows.invalidate());
    expect(rowOf("perlica").querySelector(".yui-preset-row__remove")).not.toBeNull();
  });
  it("protects a bound window's own row", () => {
    rebuild("bbbb0002");
    openManage();
    expect(rowOf("perlica").querySelector(".yui-preset-row__remove")).toBeNull();
  });

  const $ = <T extends Element>(sel: string): T => qc.el.querySelector<T>(sel)!;
  const rows = (): HTMLElement[] =>
    Array.from(qc.el.querySelectorAll<HTMLElement>(".yui-preset-pop .yui-preset-row"));
  const rowOf = (name: string): HTMLElement =>
    rows().find((r) => r.querySelector(".yui-preset-row__name")?.textContent === name)!;
  const rowById = (id: string): HTMLElement =>
    qc.el.querySelector<HTMLElement>(`.yui-preset-pop [data-preset-id="${id}"]`)!;
  const openManage = (): void => act(() => $<HTMLButtonElement>(".yui-preset__manage").click());
  function typeInto(input: HTMLInputElement, value: string, key?: string): void {
    input.value = value;
    act(() => input.dispatchEvent(new Event("input", { bubbles: true })));
    if (key) act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
  }

  it("a photo picked in the manage list shows in the character header", async () => {
    const url = "asset://localhost/app-data/cards/aaaa0001.png?v=1";
    const pickPresetPhoto = vi.fn(async () => url);
    qc.dispose();
    qc = createQuickControls({
      ...defaultQcArgs(mount),
      presetRegistry: registry,
      pickPresetPhoto,
    });
    qc.open();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    openManage();
    act(() => rowOf("natsume").querySelector<HTMLButtonElement>(".yui-preset-row__photo")!.click());

    await vi.waitFor(() => expect(head("natsume").querySelector("img")?.src).toBe(url));
    expect(pickPresetPhoto).toHaveBeenCalledWith("aaaa0001");
    expect(document.querySelector("dialog.yui-photo-dialog")).not.toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("a press inside an open dialog leaves the manage popover open", () => {
    openManage();
    const dialog = document.body.appendChild(document.createElement("dialog"));
    dialog.setAttribute("open", "");
    const inner = dialog.appendChild(document.createElement("button"));

    act(() => inner.dispatchEvent(new Event("pointerdown", { bubbles: true })));

    expect($<HTMLElement>(".yui-preset-pop").hidden).toBe(false);
    dialog.remove();
  });

  it("names the shown preset on each tab's scope line and on each differing group", () => {
    const heading = (): string | null | undefined =>
      qc.el.querySelector(".yui-quick__heading .yui-tabpanel__scope")?.textContent;
    const group = (tab: string, index: number): string | null | undefined =>
      [...qc.el.querySelectorAll(`#yui-panel-${tab} .yui-tabgroup`)][index]?.querySelector(
        ".yui-tabgroup__scope",
      )?.textContent;
    act(() => qc.open({ page: "connection" }));
    expect(heading()).toBe("Applies to natsume only");
    expect(group("voice", 1)).toBe("Applies to every character");
    expect(group("connection", 1)).toBe("Applies to every character");
    act(() => qc.open({ page: "general" }));
    expect(heading()).toBe("Applies to every character");
  });

  it("shows the Connection tab's scope line on a window that opens on Connection", () => {
    qc.dispose();
    qc = createQuickControls({
      ...defaultQcArgs(mount),
      presetRegistry: registry,
      openOnConnection: true,
    });
    qc.open();
    const scope = qc.el.querySelector<HTMLElement>(".yui-quick__heading .yui-tabpanel__scope");
    expect(scope?.hidden).toBe(false);
    expect(scope?.textContent).toBe("Applies to natsume only");
  });

  it("an open tip takes the first Escape; the next closes the window with the draft committed in the existing order", () => {
    openManage();
    const manage = $<HTMLButtonElement>(".yui-preset__manage");
    keyboardFocus(manage);
    expect(shownTip()).toBe("Manage characters");
    let atClose: unknown[] = [];
    onCloseWindow.mockImplementation(() => {
      flushSync(() => {});
      atClose = [shownTip(), $<HTMLElement>(".yui-preset-pop").hidden];
    });

    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    // The open tip takes the first Escape; the next one closes the window.
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(atClose).toEqual([undefined, true]);
  });

  it("a photo pick that resolves after the panel is gone opens no dialog", async () => {
    let resolvePick!: (url: string) => void;
    const pickPresetPhoto = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolvePick = resolve;
        }),
    );
    act(() => qc.dispose());
    qc = createQuickControls({
      ...defaultQcArgs(mount),
      presetRegistry: registry,
      pickPresetPhoto,
    });
    qc.open();
    openManage();
    act(() => rowOf("perlica").querySelector<HTMLButtonElement>(".yui-preset-row__photo")!.click());

    act(() => qc.dispose());
    resolvePick("asset://localhost/app-data/cards/bbbb0002.png?v=1");
    await act(async () => {});

    expect(pickPresetPhoto).toHaveBeenCalledWith("bbbb0002");
    expect(document.querySelector("dialog.yui-photo-dialog")).toBeNull();
  });

  // Esc hands focus back to the dots button; an outside press leaves it on the control pressed.
  it.each([
    [
      "Escape",
      () => {
        act(() => {
          $(".yui-preset-pop button")!.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
          );
        });
      },
      ".yui-preset__manage",
    ],
    [
      "a press outside it",
      () => {
        const tab = $<HTMLButtonElement>("#yui-tab-connection");
        tab.focus();
        act(() => tab.dispatchEvent(new Event("pointerdown", { bubbles: true })));
      },
      "#yui-tab-connection",
    ],
  ])("closes the manage popover on %s", (_label, close, focusSel) => {
    openManage();

    close();

    expect($<HTMLElement>(".yui-preset-pop").hidden).toBe(true);
    expect($(".yui-preset__manage").getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe($(focusSel));
    expect(onCloseWindow).not.toHaveBeenCalled();
  });

  it("offers delete on neither the default nor the active character", () => {
    openManage();

    expect(
      rows().map((r) => [
        r.querySelector(".yui-preset-row__name")?.textContent,
        r.querySelector(".yui-preset-row__badge")?.textContent ?? null,
        !!r.querySelector(".yui-preset-row__remove"),
      ]),
    ).toEqual([
      ["Unnamed character", null, false],
      ["natsume", "Main window", false],
      ["perlica", null, true],
    ]);
  });

  it("creates a character from the name field and marks a taken name invalid", () => {
    openManage();
    act(() =>
      (
        within($(".yui-preset-pop") as HTMLElement).getByRole("button", {
          name: "New character",
        }) as HTMLButtonElement
      ).click(),
    );
    const field = $<HTMLElement>(".yui-preset-new");
    const input = field.querySelector<HTMLInputElement>("input")!;

    typeInto(input, "natsume", "Enter");
    expect(field.classList.contains("is-invalid")).toBe(true);
    expect(field.querySelector(".yui-input-row__error")?.textContent).toBe(
      "natsume already exists",
    );
    expect(registry.get().list).toHaveLength(3);

    typeInto(input, "kanna", "Enter");
    expect(registry.get().list.at(-1)).toEqual({ id: "cccc0003", name: "kanna" });
    expect(rows().map((r) => r.querySelector(".yui-preset-row__name")?.textContent)).toEqual([
      "Unnamed character",
      "natsume",
      "perlica",
      "kanna",
    ]);
  });

  it("renames a character inline and syncs stored card.name", () => {
    localStorage.setItem(
      "yui.bbbb0002.agent",
      JSON.stringify({
        reasoning_effort: "default",
        send_card: true,
        card: { ...EMPTY_CARD, name: "perlica" },
      }),
    );
    openManage();
    act(() =>
      rowOf("perlica").querySelector<HTMLButtonElement>(".yui-preset-row__rename")!.click(),
    );
    const input = $<HTMLInputElement>(".yui-preset-row.is-renaming input");

    typeInto(input, "endmin", "Enter");

    expect(registry.get().list[2]).toEqual({ id: "bbbb0002", name: "endmin" });
    expect(JSON.parse(localStorage.getItem("yui.bbbb0002.agent")!).card.name).toBe("endmin");
    expect(rowOf("endmin")).toBeInstanceOf(HTMLElement);
  });

  it("syncs card name on CardSection commit only when registry.rename succeeds, and shows Unnamed character when default is blank", () => {
    history.replaceState(null, "", "/?edit=default");
    qc.dispose();
    const agentSettings = createAgentSettings({ storage: localStorageAgentStorage() });
    qc = createQuickControls({
      ...defaultQcArgs(mount),
      presetRegistry: registry,
      agentSettings,
      getPersona: () => persona,
    });
    qc.open({ page: "character" });
    const nameInput = () => qc.el.querySelector<HTMLInputElement>('[data-card-field="name"]')!;

    fireEvent.change(nameInput(), { target: { value: "natsume" } });
    expect(nameInput().getAttribute("aria-invalid")).toBe("true");
    expect(registry.get().list[0]?.name).toBe("default");
    expect(agentSettings.get().card).toBeNull();

    fireEvent.change(nameInput(), { target: { value: "Mio" } });
    expect(registry.get().list[0]?.name).toBe("Mio");
    expect(agentSettings.get().card?.name).toBe("Mio");
    expect(headById("default").querySelector(".yui-chead__name")?.textContent).toBe("Mio");

    fireEvent.change(nameInput(), { target: { value: "" } });
    expect(registry.get().list[0]?.name).toBe("default");
    expect(agentSettings.get().card?.name).toBe("");
    expect(headById("default").querySelector(".yui-chead__name")?.textContent).toBe(
      "Unnamed character",
    );
  });

  it("deletes a character after the inline confirm", () => {
    openManage();
    act(() =>
      rowOf("perlica").querySelector<HTMLButtonElement>(".yui-preset-row__remove")!.click(),
    );

    expect($(".yui-preset-pop .yui-confirm__q").textContent).toBe(
      "Delete perlica and her history?",
    );
    act(() =>
      (
        within($(".yui-preset-pop") as HTMLElement).getByRole("button", {
          name: "Delete",
        }) as HTMLButtonElement
      ).click(),
    );

    expect(registry.get().list.map((e) => e.name)).toEqual(["default", "natsume"]);
  });
});
