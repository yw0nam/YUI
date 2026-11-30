/** Screen changes: the four screen-watch knobs, their effective values in the fold summary, and the foot. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../logger";
import type {
  ScreenKnobSettingsStore,
  ScreenOverrides,
} from "../../../../settings/capture/screen-settings";
import { t } from "../../../i18n";
import { SCREEN_KNOB_FIELDS } from "../../constants";
import { SwitchRow, type SwitchRowStore } from "../../switches/switch-row";
import { NumberRow } from "../number-row";
import { SourceGroup } from "../source-group";

/** The override when set, else the bundled default, else 0. */
const effective = (
  overrides: Readonly<ScreenOverrides>,
  defaults: ScreenOverrides | undefined,
  key: keyof ScreenOverrides,
): number => (overrides[key] > 0 ? overrides[key] : (defaults?.[key] ?? 0));

export function ScreenGroup({
  settings,
  log,
  store,
  defaults,
}: {
  /** Screen watch on/off. */
  settings: SwitchRowStore;
  log: Logger;
  store: ScreenKnobSettingsStore;
  defaults: ScreenOverrides | undefined;
}) {
  const overrides = useSyncExternalStore(store.subscribe, store.current);
  const aside = SCREEN_KNOB_FIELDS.map((field) => {
    const ms = effective(overrides, defaults, field.key);
    return ms > 0
      ? t("screen.timing_value", { n: Math.round(ms / field.unitMs), unit: t(field.suffixKey) })
      : "";
  })
    .filter(Boolean)
    .join(" · ");

  return (
    <SourceGroup
      store={settings}
      row={
        <SwitchRow
          className="yui-screen-switch"
          labelKey="screen.label"
          subKey="screen.sub"
          ariaKey="screen.aria"
          store={settings}
          logKey="screen_watch_toggle"
          log={log}
        />
      }
      title={t("screen.timing")}
      aside={aside}
    >
      {SCREEN_KNOB_FIELDS.map((field) => {
        const ms = effective(overrides, defaults, field.key);
        return (
          <NumberRow
            key={field.key}
            id={field.id}
            label={t(field.labelKey)}
            sub={t(field.subKey)}
            min={field.min}
            max={field.max}
            unit={t(field.suffixKey)}
            value={ms > 0 ? Math.round(ms / field.unitMs) : null}
            commit={(typed) => {
              const rounded = Math.round(typed ?? 0);
              const units = rounded > 0 ? Math.min(Math.max(rounded, field.min), field.max) : 0;
              store.set({ [field.key]: units * field.unitMs });
            }}
          />
        );
      })}
      <p className="yui-field-hint">{t("screen.foot")}</p>
    </SourceGroup>
  );
}
