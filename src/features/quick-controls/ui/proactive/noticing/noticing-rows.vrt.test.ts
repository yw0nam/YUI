// The noticing and reasons rows in WebKit at 880x640 and 140% text: everything open, with no cut label and
// nothing past the panel's edge in en, ko and ja, and a request that lands on the row inside the panel's own scroll.

import { act } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../../../styles.css";
import "../../settings-window.css";
import { type Locale, setLocale, t } from "../../../../../ui/i18n";
import { cutInView } from "../../tabs/rest-test-helpers";
import { closePanels, openPanel, running, type Stores } from "./noticing-test-panel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const root = document.documentElement;

/** The window's row at its narrowest: the stage's column, then the panel's host. */
function host(): HTMLElement {
  document.body.innerHTML = '<div id="app"></div>';
  const app = document.querySelector<HTMLElement>("#app")!;
  const stage = app.appendChild(document.createElement("div"));
  stage.style.cssText = "flex:0 0 373px;height:100%";
  const panel = app.appendChild(document.createElement("div"));
  panel.className = "yui-settings-panel";
  return panel;
}

beforeEach(async () => {
  localStorage.clear();
  await page.viewport(880, 640);
  root.style.setProperty("--yui-text-scale", "1.4");
});

afterEach(() => {
  closePanels();
  root.style.removeProperty("--yui-text-scale");
  setLocale("en");
});

const ALIBABA_SETUP = (stores: Stores): void => {
  stores.noticingSettings.setProvider("alibaba");
  stores.noticingSettings.setSendWindowImage(true);
  stores.decisionHealthSettings.set({ kind: "refused" });
};
const FAILING = (stores: Stores): void => {
  running(stores);
  stores.excludedAppsSettings.add("A drawing app with a rather long name");
  stores.decisionHealthSettings.set({ kind: "refused" });
};

it.each(
  (["en", "ko", "ja"] as const).flatMap((locale) => [
    [locale, "set up", ALIBABA_SETUP] as const,
    [locale, "failing", FAILING] as const,
  ]),
)("keeps every row whole in %s while it is %s", async (locale: Locale, _name, stores) => {
  setLocale(locale);
  const { tab, settle } = await openPanel({ stores, titlesReadable: false, mount: host() });
  const group = tab.querySelector<HTMLElement>(".yui-noticing");
  expect(group).not.toBeNull();
  const press = async (selector: string): Promise<void> => {
    act(() => group!.querySelector<HTMLButtonElement>(selector)?.click());
    await settle();
  };
  for (const fold of group!.querySelectorAll("details")) fold.open = true;
  await press(".yui-noticing__forget button");
  await press('.yui-reason [data-act="edit"]');
  await press('.yui-reason + .yui-reason [data-act="delete"]');
  await document.fonts.ready;

  expect(cutInView(tab)).toEqual([]);
  expect(tab.scrollWidth).toBeLessThanOrEqual(tab.clientWidth);
  const edge = tab.getBoundingClientRect().right;
  const past = [...group!.querySelectorAll<HTMLElement>("b, dt, dd, p, .yui-btn")].filter(
    (el) => el.getBoundingClientRect().right > edge + 0.5 || el.scrollWidth > el.clientWidth + 1,
  );
  expect(past.map((el) => el.textContent)).toEqual([]);
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("shows in full in %s what stands in for a row", async (locale) => {
  setLocale(locale);
  const { tab } = await openPanel({ stores: running, mount: host() });
  await document.fonts.ready;
  const values = [...tab.querySelectorAll<HTMLElement>(".yui-disclosure-row__value")].filter(
    (el) => el.textContent === t("noticing.stands_in"),
  );
  expect(values).toHaveLength(1);
  expect(values.filter((el) => el.scrollWidth > el.clientWidth)).toEqual([]);
});

it("lands on the switch without scrolling the window itself", async () => {
  const { tab } = await openPanel({
    stores: running,
    mount: host(),
    request: { page: "talk", focus: "noticing" },
  });
  const at = document.activeElement!.getBoundingClientRect();
  expect(document.activeElement?.className).toContain("yui-noticing-switch");
  expect([root.scrollTop, document.body.scrollTop]).toEqual([0, 0]);
  const box = tab.getBoundingClientRect();
  expect(at.top).toBeGreaterThanOrEqual(0);
  expect(at.bottom).toBeLessThanOrEqual(Math.min(innerHeight, box.bottom));
});
