// @vitest-environment jsdom
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGuardrailsSettings } from "../../../../settings/backend/guardrails-settings";
import { createFlagSettings } from "../../../../settings/persisted-store";
import { setLocale, t } from "../../../../ui/i18n";
import { renderPage } from "../test-helpers";
import { createTogetherPage } from "./together-page";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pages: { unmount(): void }[] = [];
const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

function build(extra?: Partial<Parameters<typeof createTogetherPage>[0]>) {
  const page = renderPage(createTogetherPage({ log, ...extra }));
  pages.push(page);
  return page;
}

afterEach(() => {
  act(() => {
    for (const page of pages.splice(0)) page.unmount();
  });
  document.body.innerHTML = "";
  setLocale("en");
});

describe("createTogetherPage — switch rows", () => {
  it("renders no section when there are no rows and no cap", () => {
    const page = build();
    expect(page.el.querySelector(".yui-sec")).toBeNull();
  });

  it("renders the three switch rows in page order with their label, sub and aria state", () => {
    setLocale("en");
    const page = build({
      unifiedChatSwitch: createFlagSettings(false),
      oneVoiceSettings: createFlagSettings(true),
      relationsSwitch: createFlagSettings(true),
    });

    const rowsEl = [...page.el.querySelectorAll<HTMLElement>(".yui-row")];
    expect(rowsEl.map((row) => row.querySelector("button[role=switch]")!.className)).toEqual([
      "yui-switch yui-unified-switch",
      "yui-switch yui-one-voice-switch",
      "yui-switch yui-relations-switch",
    ]);
    expect(rowsEl.map((row) => row.querySelector(".yui-row__label")!.textContent)).toEqual([
      t("unified.enable_label"),
      t("one_voice.label"),
      t("relations.section"),
    ]);
    expect(rowsEl.map((row) => row.querySelector(".yui-row__sub")?.textContent ?? null)).toEqual([
      t("unified.enable_sub"),
      t("one_voice.sub"),
      null,
    ]);
    expect(
      rowsEl.map((row) => row.querySelector("button[role=switch]")!.getAttribute("aria-label")),
    ).toEqual([t("unified.enable_label"), t("one_voice.aria"), t("relations.aria")]);
    expect(
      rowsEl.map((row) => row.querySelector("button[role=switch]")!.getAttribute("aria-checked")),
    ).toEqual(["false", "true", "true"]);
  });

  it("puts the Unified chat row off on the page, and a click flips its store and logs the key", () => {
    setLocale("en");
    const unifiedChatSwitch = createFlagSettings(false);
    const page = build({ unifiedChatSwitch });
    const button = page.el.querySelector<HTMLButtonElement>(".yui-unified-switch")!;

    expect(button.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(button);
    expect(unifiedChatSwitch.get().enabled).toBe(true);
    expect(button.getAttribute("aria-checked")).toBe("true");
    expect(log.info).toHaveBeenCalledWith("unified_chat_toggle", { enabled: true });
  });

  it("renders the Mood switch row after Relations and flips its store on click", () => {
    setLocale("en");
    const moodSwitch = createFlagSettings(true);
    const page = build({
      relationsSwitch: createFlagSettings(true),
      moodSwitch,
    });

    const rowsEl = [...page.el.querySelectorAll<HTMLElement>(".yui-row")];
    expect(rowsEl.map((row) => row.querySelector("button[role=switch]")?.className)).toEqual([
      "yui-switch yui-relations-switch",
      "yui-switch yui-mood-switch",
    ]);
    const moodRow = rowsEl[1]!;
    expect(moodRow.querySelector(".yui-row__label")?.textContent).toBe("Mood");
    expect(moodRow.querySelector(".yui-row__sub")?.textContent).toBe(
      "Shows how each character feels under her name and in her resting face. Off keeps every face neutral.",
    );
    const button = moodRow.querySelector<HTMLButtonElement>("button[role=switch]")!;
    expect(button.getAttribute("aria-label")).toBe("Mood on or off");
    expect(button.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(button);
    expect(moodSwitch.get().enabled).toBe(false);
    expect(button.getAttribute("aria-checked")).toBe("false");
    expect(log.info).toHaveBeenCalledWith("mood_toggle", { enabled: false });
  });
});

describe("createTogetherPage — the chain cap", () => {
  it("shows the bundled default that loads after first render once its refresh runs", () => {
    let defaults:
      | { tier2_max: number; urgent_max: number; addressed_chain_max: number }
      | undefined;
    const page = build({
      rateLimitSettings: createGuardrailsSettings(),
      getRateLimitDefaults: () => defaults,
    });
    const input = page.el.querySelector<HTMLInputElement>("#yui-rate-addressed");
    expect(input).not.toBeNull();
    if (!input) return;

    expect(input.value).toBe("");
    act(() => input.focus());
    defaults = { tier2_max: 24, urgent_max: 120, addressed_chain_max: 2 };
    act(() => page.refresh());

    expect(input.value).toBe("2");
  });
});
