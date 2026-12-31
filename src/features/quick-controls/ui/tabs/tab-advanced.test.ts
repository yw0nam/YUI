// @vitest-environment jsdom
// Each tab ends with one closed Advanced fold whose summary counts the rows inside and which closes
// again on each open of the panel.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentNotifySettings } from "../../../../settings/backend/agent-notify-settings";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs } from "../test-helpers";

/** The rows each tab's Advanced holds. */
const COUNTS = [
  ["talk", 2],
  ["voice", 5],
  ["character", 4],
  ["movement", 3],
  ["connection", 8],
  ["general", 1],
] as const;

describe("createQuickControls — Advanced", () => {
  let mount: HTMLElement;

  beforeEach(() => {
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    localStorage.clear();
    setLocale("en");
    mount = document.createElement("div");
    document.body.appendChild(mount);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function build() {
    return createQuickControls({
      ...defaultQcArgs(mount),
      agentNotifySettings: createAgentNotifySettings(),
      onOpenDevtools: vi.fn(),
    });
  }

  function advanced(qc: ReturnType<typeof createQuickControls>, tab: string): HTMLDetailsElement {
    return qc.el.querySelector<HTMLDetailsElement>(
      `#yui-panel-${tab} details.yui-tabadvanced__fold`,
    )!;
  }

  it("ends a tab with one closed Advanced fold that counts its rows", () => {
    const qc = build();
    qc.open();

    for (const [tab, count] of COUNTS) {
      const details = advanced(qc, tab);
      expect(details).toBeInstanceOf(HTMLDetailsElement);
      expect(details.open).toBe(false);
      expect(details.querySelector("summary")?.textContent?.trim()).toBe(`Advanced · ${count}`);
      expect(details.closest(".yui-tabpanel")?.id).toBe(`yui-panel-${tab}`);
    }
    qc.dispose();
  });

  it("closes again on each open of the panel", () => {
    const qc = build();
    qc.open();
    const talk = advanced(qc, "talk");
    const voice = advanced(qc, "voice");
    expect(talk).toBeInstanceOf(HTMLDetailsElement);
    expect(voice).toBeInstanceOf(HTMLDetailsElement);
    act(() => {
      talk.open = true;
      voice.open = true;
    });

    act(() => qc.open());

    expect(talk?.open).toBe(false);
    expect(voice?.open).toBe(false);
    qc.dispose();
  });

  it("counts the rows it renders now as they change", async () => {
    const qc = build();
    qc.open();
    const details = advanced(qc, "talk");
    expect(details).toBeInstanceOf(HTMLDetailsElement);
    const summary = () => details.querySelector("summary")!.textContent!.trim();

    const row = document.createElement("div");
    row.className = "yui-row";
    row.innerHTML = '<div class="yui-row__label">Probe setting</div>';
    await act(async () => {
      details.append(row);
      await Promise.resolve();
    });
    expect(summary()).toBe("Advanced · 3");

    const second = row.cloneNode(true) as HTMLElement;
    await act(async () => {
      details.append(second);
      await Promise.resolve();
    });
    expect(summary()).toBe("Advanced · 4");

    await act(async () => {
      second.remove();
      await Promise.resolve();
    });
    expect(summary()).toBe("Advanced · 3");
    qc.dispose();
  });

  /** A row that opens in place, as DisclosureRow draws it, with two fields. */
  function probeFold(label: string, field: string): HTMLElement {
    const el = document.createElement("div");
    el.className = "yui-disclosure-row";
    el.innerHTML = `<div class="yui-disclosure-row__switch"></div><details><summary><span class="yui-row__label">${label}</span></summary><div><div class="yui-row"><div class="yui-row__label">${field}</div></div><div class="yui-row"></div></div></details>`;
    return el;
  }

  it("counts a row that opens in place as one, without its fields", async () => {
    const qc = build();
    qc.open();
    const details = advanced(qc, "talk");
    await act(async () => {
      details.append(probeFold("Probe source", "Probe minutes"));
      await Promise.resolve();
    });

    expect(details.querySelector("summary")!.textContent!.trim()).toBe("Advanced · 3");
    qc.dispose();
  });

  it("search finds a row that opens in place by its name, with its fields kept, and hides the others whole", async () => {
    const qc = build();
    qc.open();
    const details = advanced(qc, "talk");
    const named = probeFold("Zebra source", "Minutes");
    const holding = probeFold("Other source", "Zebra limit");
    const other = probeFold("Third source", "Seconds");
    await act(async () => {
      details.append(named, holding, other);
      await Promise.resolve();
    });
    act(() => {
      fireEvent.change(qc.el.querySelector<HTMLInputElement>(".yui-search__input")!, {
        target: { value: "zebra" },
      });
    });

    const state = (el: HTMLElement) => ({
      hidden: el.hasAttribute("data-search-hidden"),
      open: el.querySelector("details")!.open,
      fieldHidden: el.querySelector(".yui-row")!.hasAttribute("data-search-hidden"),
    });
    expect([named, holding, other].map(state)).toEqual([
      { hidden: false, open: false, fieldHidden: false },
      { hidden: false, open: true, fieldHidden: false },
      { hidden: true, open: false, fieldHidden: true },
    ]);
    qc.dispose();
  });

  it("search opens a closed Advanced that holds a match and shows only matching rows", async () => {
    const qc = build();
    qc.open();
    const details = advanced(qc, "talk");
    expect(details).toBeInstanceOf(HTMLDetailsElement);
    const row = document.createElement("div");
    row.className = "yui-row";
    row.innerHTML = '<div class="yui-row__label">Probe setting</div>';
    await act(async () => {
      details.append(row);
      await Promise.resolve();
    });
    const input = qc.el.querySelector<HTMLInputElement>(".yui-search__input")!;

    act(() => {
      fireEvent.change(input, { target: { value: "probe" } });
    });

    expect(details.open).toBe(true);
    expect(row.classList.contains("is-match")).toBe(true);
    expect(row.hasAttribute("data-search-hidden")).toBe(false);
    expect(qc.el.querySelector<HTMLElement>("#yui-panel-talk")!.hidden).toBe(false);
    expect(qc.el.querySelector<HTMLElement>("#yui-panel-voice")!.hidden).toBe(true);

    act(() => {
      fireEvent.change(input, { target: { value: "" } });
    });
    expect(details.open).toBe(false);
    qc.dispose();
  });
});
