// @vitest-environment jsdom
/**
 * readings-row.test.tsx — the pronunciation list row of the Voice tab: what typing commits,
 * its entry count at rest, when a store change redraws, and the line naming skipped lines.
 */

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createReadingsSettings } from "../../../../../settings/voice/readings-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pages: ReturnType<typeof createQuickControls>[] = [];

function setup(text = "") {
  const store = createReadingsSettings({ storage: { load: () => ({ text }), save: () => {} } });
  const mount = document.body.appendChild(document.createElement("div"));
  const qc = createQuickControls({ ...defaultQcArgs(mount), readingsSettings: store });
  qc.open({ page: "voice" });
  pages.push(qc);
  const root = qc.el;
  const page = { el: root, qc };
  const textarea = root.querySelector<HTMLTextAreaElement>(".yui-reading textarea")!;
  const entry = root.querySelector<HTMLElement>(".yui-reading__entry")!;
  const message = root.querySelector<HTMLElement>(".yui-reading__skipped")!;
  const type = (value: string) => {
    fireEvent.input(textarea, { target: { value } });
  };
  return { page, store, textarea, entry, message, type };
}

describe("ReadingsRow", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => {
    act(() => {
      for (const qc of pages.splice(0)) qc.dispose();
    });
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("commits what is typed to the store", () => {
    const { store, type } = setup();
    type("秧秧=ヤンヤン");
    expect(store.get()).toEqual({ text: "秧秧=ヤンヤン" });
  });

  it("redraws a store change when the textarea is not focused", () => {
    const { store, textarea } = setup();
    act(() => store.setText("穂穂=スイスイ"));
    expect(textarea.value).toBe("穂穂=スイスイ");
  });

  it("leaves the textarea alone on a store change while it is focused", () => {
    const { store, textarea } = setup();
    textarea.focus();
    textarea.value = "typing";
    act(() => store.setText("穂穂=スイスイ"));
    expect(textarea.value).toBe("typing");
  });

  it("takes another window's write while the textarea is focused", () => {
    const { store, textarea } = setup();
    textarea.focus();
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    act(() => store.setText("穂穂=スイスイ"));
    expect(textarea.value).toBe("穂穂=スイスイ");
  });

  it("shows the stored text and flags its skipped line, until it is fixed", () => {
    const { textarea, entry, message, type } = setup("a=b\nnoequals");
    expect(textarea.value).toBe("a=b\nnoequals");
    expect(entry.classList.contains("is-invalid")).toBe(true);
    expect(message.textContent).toBe("Line 2 is skipped: write it as word=reading");

    type("a=b\nc=d");
    expect(entry.classList.contains("is-invalid")).toBe(false);
    expect(message.textContent).toBe("");
  });

  it("keeps the invalid state apart from search while a query names the row", () => {
    const mount = document.body.appendChild(document.createElement("div"));
    const qc = createQuickControls({
      ...defaultQcArgs(mount),
      readingsSettings: createReadingsSettings({
        storage: { load: () => ({ text: "a=b\nnoequals" }), save: () => {} },
      }),
    });
    qc.open({ page: "voice" });
    const searchInput = qc.el.querySelector<HTMLInputElement>(".yui-search__input")!;
    const textarea = qc.el.querySelector<HTMLTextAreaElement>(".yui-reading textarea")!;
    const entry = qc.el.querySelector<HTMLElement>(".yui-reading__entry")!;
    const entryClasses = entry.classList;
    const listWrites = [
      vi.spyOn(DOMTokenList.prototype, "add"),
      vi.spyOn(DOMTokenList.prototype, "remove"),
      vi.spyOn(DOMTokenList.prototype, "toggle"),
    ];
    const type = (value: string) => {
      fireEvent.input(textarea, { target: { value } });
    };

    act(() => {
      fireEvent.change(searchInput, { target: { value: "pronunciation" } });
    });
    expect(entry.closest(".yui-reading")?.hasAttribute("data-search-hidden")).toBe(false);
    expect(entry.classList.contains("is-invalid")).toBe(true);

    type("a=b\nc=d");
    expect(entry.classList.contains("is-invalid")).toBe(false);

    type("a=b\nnoequals");
    expect(entry.classList.contains("is-invalid")).toBe(true);

    act(() => {
      fireEvent.change(searchInput, { target: { value: "" } });
    });
    expect(entry.classList.contains("is-invalid")).toBe(true);
    expect(
      listWrites.some((spy) => spy.mock.contexts.some((context) => context === entryClasses)),
    ).toBe(false);
    act(() => qc.dispose());
  });

  it("shows the localized format placeholder and the entry count on the closed row", () => {
    const { textarea } = setup("a=b\nc=d\nnoequals");
    expect(textarea.placeholder).toBe("API=ay-pee-eye");
    expect(document.querySelector(".yui-reading .yui-disclosure-row__value")?.textContent).toBe(
      "2 entries",
    );
  });

  it("lists several skipped lines", () => {
    const { message, type } = setup();
    type("x\na=b\n=y");
    expect(message.textContent).toBe("Lines 1, 3 are skipped: write each as word=reading");
  });
});
