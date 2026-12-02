// @vitest-environment jsdom
// The relation line and the reasons card, through the preset header.

import { act, cleanup, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FlagSettingsStore } from "../../../settings/persisted-store";
import { presetIdForWindow } from "../../../settings/preset/active-preset";
import { createPetWindows, type PetWindows } from "../../../settings/preset/pet-windows";
import {
  createPresetRegistry,
  type PresetRegistry,
} from "../../../settings/preset/preset-registry";
import {
  createRelationsStore,
  type Relations,
  type RelationsStore,
} from "../../../settings/relations/relations-store";
import { createRelationsSwitch } from "../../../settings/relations/relations-switch";
import { setLocale } from "../../i18n";
import { createEditedPreset } from "./edited-preset";
import { PresetHeader, type PresetHeaderHandle } from "./preset-header";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOUR = 3_600_000;
const NOW = new Date(2026, 9, 22, 12, 0).getTime();

const OWN: Relations = {
  user: {
    value: 5,
    updated_at: NOW - HOUR,
    log: [
      { at: NOW - HOUR, delta: 2, why: "asked how my day was" },
      { at: NOW - 2 * HOUR, delta: 1, why: "laughed at the joke" },
      { at: NOW - 3 * HOUR, delta: 1, why: "fixed my window" },
      { at: NOW - 4 * HOUR, delta: 1, why: "said hello" },
    ],
    note: "trusts the work, doubts the promises",
  },
  aaaa0001: {
    value: -6,
    updated_at: NOW - 2 * HOUR,
    log: [{ at: NOW - 2 * HOUR, delta: -2, why: "took the chair" }],
  },
};

describe("preset header — relations", () => {
  let root: HTMLElement;
  let registry: PresetRegistry;
  let store: RelationsStore;

  function build(
    relations: Relations = OWN,
    petWindows?: PetWindows,
    relationsSwitch: FlagSettingsStore = createRelationsSwitch({ load: () => null, save() {} }),
  ): void {
    act(() => cleanup());
    store?.dispose();
    store = createRelationsStore({ storage: { load: () => relations, save: () => {} } });
    const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    act(() => {
      render(
        <PresetHeader
          edited={createEditedPreset(registry, presetIdForWindow(), () => {})}
          registry={registry}
          log={log}
          petWindows={petWindows}
          relationsStore={store}
          relationsSwitch={relationsSwitch}
          onEditTarget={vi.fn()}
          handle={createRef<PresetHeaderHandle>()}
        />,
        { container: root.appendChild(document.createElement("div")) },
      );
    });
  }

  const relations = (scope: string) =>
    [...root.querySelectorAll<HTMLElement>(`${scope} .yui-relation[data-target]`)].map((s) => ({
      target: s.dataset.target,
      attitude: s.querySelector<HTMLElement>(".yui-hearts")?.dataset.attitude,
      name: s.querySelector(".yui-relation__to")?.textContent,
    }));

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    localStorage.clear();
    localStorage.setItem(
      "yui.presets",
      JSON.stringify({
        active: "default",
        list: [
          { id: "default", name: "natsume" },
          { id: "aaaa0001", name: "perlica" },
          { id: "bbbb0002", name: "shino" },
        ],
      }),
    );
    setLocale("en");
    root = document.createElement("div");
    document.body.appendChild(root);
    registry = createPresetRegistry();
    build();
  });

  afterEach(() => {
    act(() => cleanup());
    store.dispose();
    registry.dispose();
    root.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("lists this preset's relation toward each rated target, user first", () => {
    const line = root.querySelector<HTMLElement>(".yui-preset__rel")!;

    expect(line.getAttribute("aria-label")).toBe("How natsume feels");
    expect(relations(".yui-preset__rel")).toEqual([
      { target: "user", attitude: "warm", name: "you" },
      { target: "aaaa0001", attitude: "cold", name: "perlica" },
    ]);
  });

  it("shows the empty sentence while this preset has no record, and the chip once it rates someone", () => {
    build({});

    expect(
      root.querySelector<HTMLElement>(".yui-preset__rel")!.querySelector(".yui-preset__rel-empty")
        ?.textContent,
    ).toBe("No one rated yet");

    act(() => store.rate("user", 2, "said hello", NOW));
    const line = root.querySelector<HTMLElement>(".yui-preset__rel")!;

    expect(line.querySelector(".yui-preset__rel-empty")).toBeNull();
    expect(line.querySelectorAll(".yui-relation[data-target]")).toHaveLength(1);
  });

  it("adds a relation as soon as this preset rates a new target", () => {
    act(() => store.rate("bbbb0002", -2, "hummed off key", NOW));

    expect(relations(".yui-preset__rel").map((s) => s.target)).toEqual([
      "user",
      "bbbb0002",
      "aaaa0001",
    ]);
  });

  it("orders the rated targets by value after the user, close first", () => {
    registry.dispose();
    localStorage.setItem(
      "yui.presets",
      JSON.stringify({
        active: "default",
        list: [
          { id: "default", name: "natsume" },
          { id: "aaaa0001", name: "perlica" },
          { id: "bbbb0002", name: "shino" },
          { id: "cccc0003", name: "ilta" },
        ],
      }),
    );
    registry = createPresetRegistry();
    build({
      user: { value: 5, updated_at: NOW - HOUR, log: [] },
      aaaa0001: { value: 2, updated_at: NOW - HOUR, log: [] },
      bbbb0002: { value: 12, updated_at: NOW - HOUR, log: [] },
      cccc0003: { value: -5, updated_at: NOW - HOUR, log: [] },
    });

    expect(
      [...root.querySelectorAll<HTMLElement>(".yui-preset__rel .yui-relation[data-target]")].map(
        (s) => s.dataset.target,
      ),
    ).toEqual(["user", "bbbb0002", "aaaa0001", "cccc0003"]);
  });

  it("folds the rated targets whose window is closed behind a +N chip, unfolded across a re-render", () => {
    const petWindows = createPetWindows({
      storage: { load: () => ({ open: ["aaaa0001"] }), save: () => {} },
    });
    const seed = {
      user: { value: 5, updated_at: NOW - HOUR, log: [] },
      aaaa0001: { value: 8, updated_at: NOW - HOUR, log: [] },
      bbbb0002: { value: -3, updated_at: NOW - HOUR, log: [] },
    };
    try {
      build(seed, petWindows);
      const line = root.querySelector<HTMLElement>(".yui-preset__rel")!;
      const more = line.querySelector<HTMLButtonElement>(".yui-relation--more")!;

      expect(relations(".yui-preset__rel").map((s) => s.target)).toEqual([
        "user",
        "aaaa0001",
        "bbbb0002",
      ]);
      expect(
        line.querySelector('.yui-relation[data-target="aaaa0001"]')?.hasAttribute("data-folded"),
      ).toBe(false);
      expect(
        line.querySelector('.yui-relation[data-target="bbbb0002"]')?.hasAttribute("data-folded"),
      ).toBe(true);
      expect(line.classList.contains("is-unfolded")).toBe(false);
      expect(more.textContent).toBe("+1");
      expect(more.getAttribute("aria-label")).toBe("Show 1 more");

      act(() => more.click());
      expect(line.classList.contains("is-unfolded")).toBe(true);
      expect(more.getAttribute("aria-expanded")).toBe("true");

      // A store write re-renders the line; it stays unfolded.
      act(() => store.rate("user", 1, "kept a promise", NOW));
      const next = root.querySelector<HTMLElement>(".yui-preset__rel")!;
      expect(next.classList.contains("is-unfolded")).toBe(true);
      expect(
        next.querySelector<HTMLButtonElement>(".yui-relation--more")!.getAttribute("aria-expanded"),
      ).toBe("true");
    } finally {
      petWindows.dispose();
    }
  });

  it("hides the line while the Relations switch is off and shows it again when on", () => {
    const relationsSwitch = createRelationsSwitch({ load: () => ({ enabled: false }), save() {} });
    build(OWN, undefined, relationsSwitch);

    expect(root.querySelector(".yui-preset__rel")!.hasAttribute("hidden")).toBe(true);
    act(() => relationsSwitch.setEnabled(true));
    expect(root.querySelector(".yui-preset__rel")!.hasAttribute("hidden")).toBe(false);
  });

  it("folds the chips past the line's width into +N, and folds them again under an unfolded re-render", () => {
    const proto = HTMLElement.prototype;
    // A 180px line; each shown child is 60px wide; an unfolded line wraps, so nothing overflows.
    Object.defineProperty(proto, "clientWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("yui-preset__rel") ? 180 : 0;
      },
    });
    Object.defineProperty(proto, "scrollWidth", {
      configurable: true,
      get(this: HTMLElement) {
        if (this.classList.contains("is-unfolded")) return this.clientWidth;
        return 60 * [...this.children].filter((c) => !c.hasAttribute("data-folded")).length;
      },
    });
    const petWindows = createPetWindows({
      storage: { load: () => ({ open: ["aaaa0001", "bbbb0002"] }), save: () => {} },
    });
    try {
      build(
        {
          user: { value: 5, updated_at: NOW - HOUR, log: [] },
          aaaa0001: { value: 8, updated_at: NOW - HOUR, log: [] },
          bbbb0002: { value: -3, updated_at: NOW - HOUR, log: [] },
        },
        petWindows,
      );
      const line = root.querySelector<HTMLElement>(".yui-preset__rel")!;
      const chips = [...line.querySelectorAll<HTMLElement>(".yui-relation[data-target]")];
      const more = line.querySelector<HTMLButtonElement>(".yui-relation--more")!;

      expect(chips.map((c) => [c.dataset.target, c.hasAttribute("data-folded")])).toEqual([
        ["user", false],
        ["aaaa0001", false],
        ["bbbb0002", true],
      ]);
      expect(more.textContent).toBe("+1");
      expect(more.getAttribute("aria-label")).toBe("Show 1 more");

      act(() => more.click());
      act(() => store.rate("user", 1, "kept a promise", NOW));
      const next = root.querySelector<HTMLElement>(".yui-preset__rel")!;
      const nextMore = next.querySelector<HTMLButtonElement>(".yui-relation--more")!;
      expect(next.classList.contains("is-unfolded")).toBe(true);
      expect(
        next.querySelector('.yui-relation[data-target="bbbb0002"]')?.hasAttribute("data-folded"),
      ).toBe(true);
      expect(nextMore.textContent).toBe("+1");
      expect(nextMore.hidden).toBe(false);
    } finally {
      petWindows.dispose();
      delete (proto as { clientWidth?: number }).clientWidth;
      delete (proto as { scrollWidth?: number }).scrollWidth;
    }
  });

  it("fills the reasons card on hover and closes it on Escape", () => {
    const relation = root.querySelector<HTMLElement>(
      '.yui-preset__rel .yui-relation[data-target="user"]',
    )!;
    const card = root.querySelector<HTMLElement>(".yui-reasons")!;

    act(() => relation.dispatchEvent(new Event("pointerover", { bubbles: true })));

    expect(card.classList.contains("is-open")).toBe(true);
    expect(relation.getAttribute("aria-describedby")).toBe(card.id);
    expect(card.querySelector(".yui-reasons__head")?.textContent).toBe("natsume: warm to you");
    expect(card.querySelector(".yui-reasons__note")?.textContent).toBe(
      "trusts the work, doubts the promises",
    );
    expect([...card.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "rose: asked how my day was1h",
      "rose: laughed at the joke2h",
      "rose: fixed my window3h",
    ]);

    act(() =>
      relation.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );
    expect(card.classList.contains("is-open")).toBe(false);
    expect(relation.hasAttribute("aria-describedby")).toBe(false);
  });
});
