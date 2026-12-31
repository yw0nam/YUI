/** How the app looks: its language, theme and text size. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../logger";
import {
  type createTextSizeSettings,
  TEXT_SIZES,
} from "../../../../settings/appearance/text-size-settings";
import type { createThemeSettings, Theme } from "../../../../settings/appearance/theme-settings";
import { Row } from "../../../../ui/controls/row/row";
import { Segment } from "../../../../ui/controls/segment";
import {
  getLocale,
  LOCALE_DISPLAY_NAMES,
  setLocale,
  subscribe as subscribeLocale,
  t,
} from "../../../../ui/i18n";
import { LANG_PICKER_ORDER } from "../constants";
import { TabGroup } from "../tabs/tab-group";

/** What most keep comes first, then day before night. */
const THEME_PICKER_ORDER: readonly Theme[] = ["system", "dawn", "hearth"];

interface DisplayGroupProps {
  themeSettings: ReturnType<typeof createThemeSettings>;
  textSizeSettings: ReturnType<typeof createTextSizeSettings>;
  log: Logger;
}

export function DisplayGroup({ themeSettings, textSizeSettings, log }: DisplayGroupProps) {
  const locale = useSyncExternalStore(subscribeLocale, getLocale);
  const theme = useSyncExternalStore(themeSettings.subscribe, () => themeSettings.current().theme);
  const scale = useSyncExternalStore(
    textSizeSettings.subscribe,
    () => textSizeSettings.current().scale,
  );
  return (
    <TabGroup scope="all" title={t("settings.group_display")} help={t("textsize.help")}>
      <div className="yui-group">
        <Row label={t("language.label")}>
          <Segment
            className="yui-lang-seg"
            selectOn="activate"
            label={t("language.aria")}
            options={LANG_PICKER_ORDER.map((value) => ({
              value,
              label: LOCALE_DISPLAY_NAMES[value],
            }))}
            value={locale}
            onValueChange={(next) => {
              log.info("ui_language_change", { locale: next });
              setLocale(next);
            }}
          />
        </Row>
        <Row label={t("appearance.label")}>
          <Segment
            className="yui-theme-seg"
            label={t("appearance.aria")}
            options={THEME_PICKER_ORDER.map((value) => ({
              value,
              label: t(`appearance.${value}`),
            }))}
            value={theme}
            onValueChange={(next) => {
              themeSettings.setTheme(next);
              log.info("theme_change", { theme: next });
            }}
          />
        </Row>
        <Row label={t("textsize.label")}>
          <Segment
            className="yui-textsize-seg"
            label={t("textsize.label")}
            options={TEXT_SIZES.map((value) => ({ value, label: `${value * 100}%` }))}
            value={scale}
            onValueChange={(next) => {
              textSizeSettings.setScale(next);
              log.info("text_size_change", { scale: next });
            }}
          />
        </Row>
      </div>
    </TabGroup>
  );
}
