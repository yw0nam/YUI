// The Character tab in WebKit with the real stylesheets, at the panel of an 880x640 window and 140 %
// text: every row's name shows whole and nothing runs past the panel, closed, opened and in Advanced.

import { act } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../../../styles.css";
import "../../settings-window.css";
import { createTextSizeSettings } from "../../../../../settings/appearance/text-size-settings";
import { createDominantHandSettings } from "../../../../../settings/avatar/dominant-hand-settings";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import { createPetWindows } from "../../../../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../../../../settings/preset/preset-registry";
import { createRelationsStore } from "../../../../../settings/relations/relations-store";
import { type Locale, setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

let qc: ReturnType<typeof createQuickControls> | undefined;

/** The rows that open in place, in order: on the main part, then in Advanced. */
const FOLDS: Record<Locale, string[]> = {
  en: [
    "Look",
    "Personality",
    "How she feels",
    "Add or manage characters",
    "Group chat",
    "Mood and relations",
    "Greetings",
    "Example dialogue and instructions",
  ],
  ko: [
    "모습",
    "성격",
    "나를 향한 마음",
    "캐릭터 추가와 관리",
    "함께 대화",
    "기분과 관계",
    "첫인사",
    "대화 예시와 지침",
  ],
  ja: [
    "見た目",
    "性格",
    "気持ち",
    "キャラクターの追加と管理",
    "みんなで会話",
    "気分と関係",
    "あいさつ",
    "会話例と指針",
  ],
};

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
});

afterEach(() => {
  act(() => qc?.dispose());
  qc = undefined;
  document.documentElement.style.removeProperty("--yui-text-scale");
  setLocale("en");
  localStorage.clear();
});

/** What is cut or runs past `panel`: a name, a button or a value wider than its box, or out at the right. */
function cut(panel: HTMLElement): string[] {
  const edge = panel.getBoundingClientRect().right + 0.5;
  return [
    ...panel.querySelectorAll<HTMLElement>(
      ".yui-row__label, .yui-input-row__label, .yui-btn, .yui-seg__btn, .yui-chars__meta, .yui-tabgroup__title, .yui-tabgroup__scope, textarea, [role=switch]",
    ),
  ]
    .filter((el) => el.getClientRects().length > 0)
    .filter((el) => {
      const text = el.matches("textarea, [role=switch]") ? 0 : el.scrollWidth - el.clientWidth;
      // An inline box has no client width of its own.
      const over = getComputedStyle(el).display === "inline" ? 0 : text;
      return over > 1 || el.getBoundingClientRect().right > edge;
    })
    .map((el) => el.textContent || el.id);
}

it.each([
  "ko",
  "en",
  "ja",
] as const)("cuts no name and runs past no edge in %s, closed and with every row open", async (locale) => {
  await page.viewport(507, 608);
  setLocale(locale);
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({
      active: "default",
      list: [
        { id: "default", name: "하늘" },
        { id: "bbbb0002", name: "별빛아래에서노래하는작은고양이" },
      ],
    }),
  );
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  const textSizeSettings = createTextSizeSettings();
  textSizeSettings.setScale(1.4);
  qc = createQuickControls({
    ...defaultQcArgs(document.querySelector<HTMLElement>("#app")!),
    textSizeSettings,
    presetRegistry: createPresetRegistry(),
    petWindows: createPetWindows(),
    relationsStore: createRelationsStore({ storage: { load: () => ({}), save: () => {} } }),
    moodSwitch: createFlagSettings(true),
    unifiedChatSwitch: createFlagSettings(true),
    oneVoiceSettings: createFlagSettings(true),
    dominantHandSettings: createDominantHandSettings({
      storage: { load: () => null, save: () => {} },
    }),
    onResetViewpoint: () => {},
  });
  qc.open({ page: "character" });
  await document.fonts.ready;
  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-character")!;
  const folds = [...panel.querySelectorAll<HTMLElement>(".yui-disclosure-row")];
  expect(folds.map((row) => row.querySelector(".yui-row__label")?.textContent)).toEqual(
    FOLDS[locale],
  );
  expect(cut(panel)).toEqual([]);

  for (const details of panel.querySelectorAll("details")) details.open = true;
  act(() => panel.querySelector<HTMLButtonElement>(".yui-card-export")!.click());

  expect(cut(panel)).toEqual([]);
  const body = qc.el.querySelector<HTMLElement>(".yui-quick__body")!;
  expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
});
