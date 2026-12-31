/** Screen changes: a switch row that opens the three timing knobs in place. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import type {
  ScreenKnobSettingsStore,
  ScreenOverrides,
} from "../../../../../settings/capture/screen-settings";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { SCREEN_KNOB_FIELDS } from "../../constants";
import { NumberRow } from "../../sections/number-row/number-row";
import type { SwitchRowStore } from "../../switches/store-switch-row";

/** The override when set, else the bundled default, else 0. */
const effective = (
  overrides: Readonly<ScreenOverrides>,
  defaults: ScreenOverrides | undefined,
  key: keyof ScreenOverrides,
): number => (overrides[key] > 0 ? overrides[key] : (defaults?.[key] ?? 0));

export interface ScreenRowProps {
  /** Screen watch on/off. */
  settings: SwitchRowStore;
  store: ScreenKnobSettingsStore;
  defaults: ScreenOverrides | undefined;
  /** What stands in for the row now: its switch is held off and keeps its state. */
  heldBy?: string;
  log: Logger;
}

export function ScreenRow({ settings, store, defaults, heldBy, log }: ScreenRowProps) {
  const enabled = useSyncExternalStore(settings.subscribe, () => settings.get().enabled);
  const overrides = useSyncExternalStore(store.subscribe, store.current);

  return (
    <DisclosureRow
      label={t("screen.label")}
      value={heldBy}
      switch={{
        checked: enabled && !heldBy,
        disabled: Boolean(heldBy),
        onCheckedChange: (next) => {
          settings.setEnabled(next);
          log.info("screen_watch_toggle", { enabled: next });
        },
        className: "yui-screen-switch",
      }}
    >
      {SCREEN_KNOB_FIELDS.map((field) => {
        const ms = effective(overrides, defaults, field.key);
        return (
          <NumberRow
            key={field.key}
            id={field.id}
            label={t(field.labelKey)}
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
    </DisclosureRow>
  );
}
