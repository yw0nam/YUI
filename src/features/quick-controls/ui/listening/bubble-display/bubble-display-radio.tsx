/** Bubble display radio list with a description row (which the shared Segment control does not offer). */

import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import {
  BUBBLE_DISPLAYS,
  type BubbleDisplay,
  type BubbleDisplaySettingsStore,
} from "../../../../../settings/appearance/bubble-display-settings";
import { t } from "../../../../../ui/i18n";
import "./bubble-display-radio.css";

export interface BubbleDisplayRadioProps {
  store: BubbleDisplaySettingsStore;
  log: Logger;
}

export function BubbleDisplayRadio({ store, log }: BubbleDisplayRadioProps) {
  const { mode } = useSyncExternalStore(store.subscribe, store.current, store.current);

  const handleChange = (next: unknown): void => {
    const picked = next as BubbleDisplay;
    if (picked === mode) return;
    store.setMode(picked);
    log.info("bubble_display_change", { mode: picked });
  };

  return (
    <div className="yui-stack yui-bubble-display">
      <span className="yui-row__label">{t("bubble_display.label")}</span>
      <RadioGroup
        className="yui-radio-list"
        aria-label={t("bubble_display.label")}
        value={mode}
        onValueChange={handleChange}
      >
        {BUBBLE_DISPLAYS.map((value) => (
          <Radio.Root
            key={value}
            value={value}
            nativeButton
            render={(props) => (
              <button type="button" className="yui-radio-opt" data-mode={value} {...props} />
            )}
          >
            <span className="yui-radio-opt__dot" aria-hidden="true" />
            <span className="yui-radio-opt__copy">
              <span className="yui-radio-opt__name">{t(`bubble_display.${value}`)}</span>
              <span className="yui-radio-opt__desc">{t(`bubble_display.${value}_sub`)}</span>
            </span>
          </Radio.Root>
        ))}
      </RadioGroup>
    </div>
  );
}
