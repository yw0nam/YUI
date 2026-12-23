// The Proactive page's noticing and speaking reasons sections, drawn with the real stylesheets in both themes.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import "../../../../styles.css";
import "../settings-window.css";
import { createSettingsStores } from "../../../../settings/settings-stores";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs } from "../test-helpers";

let qc: ReturnType<typeof createQuickControls> | undefined;

beforeEach(async () => {
  // The quota's hour and the reason's last day are read from the clock.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 23, 12) });
  setLocale("en");
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  await page.viewport(760, 680);
});

afterEach(() => {
  qc?.dispose();
  qc = undefined;
  vi.useRealTimers();
});

/** The page while she remembers without the Screen Recording permission, over a key Google refuses. */
function build(theme: string): HTMLElement {
  const stores = createSettingsStores({ locale: "en" });
  const { noticingSettings, speakingReasonsSettings } = stores;
  noticingSettings.setKey("google", "made-up-key");
  noticingSettings.setAccepted("google", true);
  noticingSettings.setEnabled(true);
  stores.decisionHealthSettings.set({ kind: "refused" });
  const [, stuck, , , chat] = speakingReasonsSettings.get().entries;
  speakingReasonsSettings.replaceReasons([
    { ...stuck!, label: "Going in circles", until: "2026-12-27" },
    { ...chat!, enabled: false },
  ]);
  document.documentElement.dataset.theme = theme;
  qc = createQuickControls({
    ...defaultQcArgs(document.querySelector<HTMLElement>("#app")!),
    noticing: {
      settings: noticingSettings,
      keys: stores.decisionKeySettings,
      health: stores.decisionHealthSettings,
      reasons: speakingReasonsSettings,
      activity: {
        status: async () => ({
          on: true,
          paused: false,
          opened_new: false,
          titles_readable: false,
        }),
        deleteSince: async () => {},
      },
      openScreenSettings: () => {},
    },
  });
  qc.open({ page: "react" });
  return qc.el;
}

it.each(["dawn", "hearth"] as const)("paints What she notices in %s", async (theme) => {
  const el = build(theme);
  await document.fonts.ready;
  await expect.poll(() => el.textContent).toContain("She can't see window titles now.");
  await expect
    .element(page.elementLocator(el.querySelector(".yui-noticing > .yui-group")!))
    .toMatchScreenshot(`noticing-${theme}`);
});

it.each(["dawn", "hearth"] as const)("paints Why she speaks up in %s", async (theme) => {
  const el = build(theme);
  await document.fonts.ready;
  el.querySelector<HTMLButtonElement>(".yui-reason .yui-cue__label")!.click();
  await expect.poll(() => el.querySelector(".yui-reason__editor")).not.toBeNull();
  await expect
    .element(page.elementLocator(el.querySelector(".yui-reasons")!))
    .toMatchScreenshot(`speaking-reasons-${theme}`);
});
