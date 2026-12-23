// @vitest-environment jsdom
// Each tab ends with one closed Advanced fold whose summary counts the rows inside and which closes
// again on each open of the panel.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs } from "../test-helpers";

const TABS = ["talk", "voice", "character", "movement", "connection", "general"] as const;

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
    return createQuickControls(defaultQcArgs(mount));
  }

  function advanced(qc: ReturnType<typeof createQuickControls>, tab: string): HTMLDetailsElement {
    return qc.el.querySelector<HTMLDetailsElement>(
      `#yui-panel-${tab} details.yui-tabadvanced__fold`,
    )!;
  }

  it("ends each tab with one closed Advanced fold, counting zero rows for now", () => {
    const qc = build();
    qc.open();

    for (const tab of TABS) {
      const details = advanced(qc, tab);
      expect(details).toBeInstanceOf(HTMLDetailsElement);
      expect(details.open).toBe(false);
      expect(details.querySelector("summary")?.textContent?.trim()).toBe("Advanced · 0");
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
    expect(summary()).toBe("Advanced · 1");

    const second = row.cloneNode(true) as HTMLElement;
    await act(async () => {
      details.append(second);
      await Promise.resolve();
    });
    expect(summary()).toBe("Advanced · 2");

    await act(async () => {
      second.remove();
      await Promise.resolve();
    });
    expect(summary()).toBe("Advanced · 1");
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
